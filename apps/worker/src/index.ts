import { ConfigurationError } from '@complyos/runtime/environment';
import { createDatabase } from '@complyos/runtime/database';
import { createLogger } from '@complyos/runtime/logger';
import { checkRedis } from '@complyos/runtime/redis';
import { jobStore, makeQueue, makeWorker } from '@complyos/runtime/jobs';
import { deliverOutboxBatch, validateDomainEvent } from '@complyos/runtime/governance';
import { controlWorkflowStore } from '@complyos/runtime/control-workflows';
import { processFileScans } from '@complyos/runtime/files';
import { scheduleEvidenceReminders } from '@complyos/runtime/evidence';
import { createRecurringTaskOccurrences } from '@complyos/runtime/tasks';
import { expireRiskAcceptances, scheduleRiskReviewReminders } from '@complyos/runtime/risk-workflows';
import { schedulePolicyReviews } from '@complyos/runtime/policy-publishing';
import { scheduleVendorReminders } from '@complyos/runtime/vendor-workflows';
import { createDigests,evaluateEscalations,handleNotificationEvent } from '@complyos/runtime/notifications-search';
import { processReports } from '@complyos/runtime/reports-imports';
import { processMappedImports } from '@complyos/runtime/exports-import-handlers';
import { loadEnvironment } from './config.js';
const logger = createLogger();
async function main() {
  const env = loadEnvironment();
  const db = createDatabase(env.databaseUrl);
  try { await db.query('SELECT 1'); await checkRedis(env.redisUrl); }
  catch { await db.end(); throw new Error('Worker cannot reach PostgreSQL or Redis. Check the server environment URLs.'); }
  const producer = makeQueue(env.redisUrl, env.queuePrefix);
  const consumer = makeWorker(db, env.redisUrl, env.queuePrefix, () => logger.error('Worker dependency unavailable. Check PostgreSQL and Redis connectivity.'));
  const store = jobStore(db, producer.queue, env.queuePrefix);
  let reconciling = false;
  const reconcile = async () => {
    if (reconciling) return;
    reconciling = true;
    try { await store.reconcile(); }
    catch { logger.error('Could not dispatch saved health jobs. Will retry in 10 seconds.'); }
    finally { reconciling = false; }
  };
  await reconcile();
  const timer = setInterval(() => { void reconcile(); }, 10000);
  let delivering = false;
  const deliverOutbox = async () => {
    if (delivering) return;
    delivering = true;
    try { await deliverOutboxBatch(db, 'local-worker', async event => { validateDomainEvent(event.eventType, event.payload);await handleNotificationEvent(db,{id:event.id,eventType:event.eventType,payload:event.payload as Record<string,unknown>});logger.info({ eventId: event.id, eventType: event.eventType }, 'Domain event delivered.'); }); }
    catch { logger.error('Could not deliver outbox events. Will retry.'); }
    finally { delivering = false; }
  };
  await deliverOutbox();
  const outboxTimer = setInterval(() => { void deliverOutbox(); }, 5000);
  const workflows = controlWorkflowStore(db);
  const scheduleRetests = async () => { try { const requests = await workflows.scheduleRetests(); if (requests.length) logger.info({ count: requests.length }, 'Periodic control retest requests created.'); } catch { logger.error('Could not schedule periodic control retests. Will retry.'); } };
  await scheduleRetests();
  const retestTimer = setInterval(() => { void scheduleRetests(); }, 60 * 60 * 1000);
  const scanFiles=async()=>{try{await processFileScans(db,env.files)}catch{logger.error('Could not process quarantined file scans. Will retry.')}};await scanFiles();const fileScanTimer=setInterval(()=>{void scanFiles()},10000);
  const remindEvidence=async()=>{try{const rows=await scheduleEvidenceReminders(db);if(rows.length)logger.info({count:rows.length},'Evidence expiration reminders scheduled.')}catch{logger.error('Could not schedule evidence reminders.')}};await remindEvidence();const evidenceReminderTimer=setInterval(()=>{void remindEvidence()},6*60*60*1000);
  const runDomainSchedules=async()=>{try{const[tasks,expired,reminders,policyReviews,vendorReminders]=await Promise.all([createRecurringTaskOccurrences(db),expireRiskAcceptances(db),scheduleRiskReviewReminders(db),schedulePolicyReviews(db),scheduleVendorReminders(db)]);if(tasks.length||expired.length||reminders.length||policyReviews.length||vendorReminders.length)logger.info({tasks:tasks.length,expiredAcceptances:expired.length,riskReminders:reminders.length,policyReviews:policyReviews.length,vendorReminders:vendorReminders.length},'Scheduled domain work processed.')}catch{logger.error('Could not process recurring tasks and compliance review schedules.')}};await runDomainSchedules();const domainScheduleTimer=setInterval(()=>{void runDomainSchedules()},60*60*1000);
  const runPipelines=async()=>{try{await Promise.all([processReports(db),processMappedImports(db),createDigests(db,'DAILY',new Date().toISOString().slice(0,10)),createDigests(db,'WEEKLY',`${new Date().getUTCFullYear()}-W${Math.ceil(new Date().getUTCDate()/7)}`),evaluateEscalations(db)])}catch{logger.error('Could not process reports, imports, digests, or escalations.')}};await runPipelines();const pipelineTimer=setInterval(()=>{void runPipelines()},30000);
  logger.info('ComplyOS worker started.');
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    clearInterval(timer);
    clearInterval(outboxTimer);
    clearInterval(retestTimer);
    clearInterval(fileScanTimer);
    clearInterval(evidenceReminderTimer);
    clearInterval(domainScheduleTimer);
    clearInterval(pipelineTimer);
    const deadline = setTimeout(() => process.exit(1), 10000);
    deadline.unref();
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
