import { runDueChecks } from '@complyos/runtime/automated-checks';
import { controlWorkflowStore } from '@complyos/runtime/control-workflows';
import { createDatabase } from '@complyos/runtime/database';
import { ConfigurationError } from '@complyos/runtime/environment';
import { scheduleEvidenceReminders } from '@complyos/runtime/evidence';
import { processMappedImports } from '@complyos/runtime/exports-import-handlers';
import { processFileScans } from '@complyos/runtime/files';
import { connectProvider, GITHUB_CHECKS } from '@complyos/runtime/github';
import { deliverOutboxBatch, validateDomainEvent } from '@complyos/runtime/governance';
import { integrationStore } from '@complyos/runtime/integrations-identity';
import { jobStore, makeQueue, makeWorker } from '@complyos/runtime/jobs';
import { createLogger } from '@complyos/runtime/logger';
import { createSmtpMailer } from '@complyos/runtime/mail';
import { deliverNotificationEmails, evaluateEscalations, handleNotificationEvent } from '@complyos/runtime/notifications-search';
import { schedulePolicyReviews } from '@complyos/runtime/policy-publishing';
import { checkRedis } from '@complyos/runtime/redis';
import { processReports } from '@complyos/runtime/reports-imports';
import { expireRiskAcceptances, scheduleRiskReviewReminders } from '@complyos/runtime/risk-workflows';
import { captureDailyScores } from '@complyos/runtime/scoring-dashboard';
import { createRecurringTaskOccurrences } from '@complyos/runtime/tasks';
import { scheduleVendorReminders } from '@complyos/runtime/vendor-workflows';
import { workflowStore } from '@complyos/runtime/workflows';
import { loadEnvironment } from './config.js';

const logger = createLogger();
const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE;
const reason = (error: unknown) => error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 500) : 'unknown';

async function main() {
  const env = loadEnvironment();
  const db = createDatabase(env.databaseUrl);
  try { await db.query('SELECT 1'); await checkRedis(env.redisUrl); }
  catch (error) { await db.end(); logger.error({ cause: reason(error) }, 'Worker cannot reach PostgreSQL or Redis.'); throw new Error('unreachable'); }
  const producer = makeQueue(env.redisUrl, env.queuePrefix);
  const consumer = makeWorker(db, env.redisUrl, env.queuePrefix, () => logger.error('Worker dependency unavailable. Check PostgreSQL and Redis connectivity.'));
  const mailer = createSmtpMailer(env.smtp);
  const integrations = env.integrationSecret ? integrationStore(db, env.integrationSecret, connectProvider, GITHUB_CHECKS) : null;
  if (!integrations) logger.warn('ACCESS_JWT_SECRET is not set for the worker, so scheduled GitHub checks are off.');

  /** Each job runs on its own clock. A job that fails is logged by name and never stops the others. */
  const timers: NodeJS.Timeout[] = [], running = new Set<Promise<void>>();
  const every = (name: string, interval: number, job: () => Promise<unknown>) => {
    let busy = false;
    const run = async () => {
      if (busy) return;
      busy = true;
      try { const done = await job(), count = Array.isArray(done) ? done.length : typeof done === 'number' ? done : 0; if (count) logger.info({ job: name, count }, 'Scheduled work done.'); }
      catch (error) { logger.error({ job: name, cause: reason(error) }, 'Scheduled work failed. It will be tried again.'); }
      finally { busy = false; }
    };
    const tick = () => { const current = run().finally(() => running.delete(current)); running.add(current); };
    tick();
    timers.push(setInterval(tick, interval));
  };
  const store = jobStore(db, producer.queue, env.queuePrefix);
  every('health-jobs', 10 * SECOND, async () => { await store.reconcile(); });
  every('events', 5 * SECOND, () => deliverOutboxBatch(db, 'local-worker', async event => { validateDomainEvent(event.eventType, event.payload); await handleNotificationEvent(db, { id: event.id, eventType: event.eventType, payload: event.payload as Record<string, unknown> }); }));
  every('file-scans', 10 * SECOND, () => processFileScans(db, env.files));
  every('reports', 5 * SECOND, () => processReports(db));
  every('imports', 5 * SECOND, () => processMappedImports(db));
  every('emails', 30 * SECOND, async () => { const result = await deliverNotificationEmails(db, mailer, env.webOrigin); if (result.failures.length) logger.error({ job: 'emails', failed: result.failures.length, cause: result.failures[0] }, 'Some emails were not sent. They will be tried again.'); return result.sent; });
  every('overdue-work', 5 * MINUTE, () => evaluateEscalations(db));
  every('overdue-sign-offs', 5 * MINUTE, () => workflowStore(db).escalateOverdue());
  every('control-retests', HOUR, () => controlWorkflowStore(db).scheduleRetests());
  every('evidence-reminders', HOUR, () => scheduleEvidenceReminders(db));
  every('recurring-tasks', HOUR, () => createRecurringTaskOccurrences(db));
  every('risk-acceptances', HOUR, () => expireRiskAcceptances(db));
  every('risk-reviews', HOUR, () => scheduleRiskReviewReminders(db));
  every('policy-reviews', HOUR, () => schedulePolicyReviews(db));
  every('vendor-reminders', HOUR, () => scheduleVendorReminders(db));
  every('daily-scores', HOUR, () => captureDailyScores(db));
  if (integrations) every('automated-checks', 5 * MINUTE, async () => { const result = await runDueChecks(db, integrations); if (result.failures.length) logger.error({ job: 'automated-checks', cause: result.failures[0] }, 'Some checks could not run.'); return result.ran; });
  logger.info('ComplyOS worker started.');

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    timers.forEach(clearInterval);
    const deadline = setTimeout(() => process.exit(1), 10 * SECOND);
    deadline.unref();
    await Promise.allSettled(running);
    await consumer.close();
    await producer.close();
    await db.end();
    clearTimeout(deadline);
  };
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void shutdown().catch(() => { logger.error('Worker shutdown failed.'); process.exitCode = 1; }); });
}
main().catch((error: unknown) => {
  logger.error(error instanceof ConfigurationError ? error.message : 'Worker startup failed. Check the PostgreSQL/Redis URLs and apply the database migration.');
  process.exitCode = 1;
});
