import { createApp } from './app.js';
import { ConfigurationError, loadEnvironment } from './config/environment.js';
import { createDatabase } from '@complyos/runtime/database';
import { createLogger } from '@complyos/runtime/logger';
import { checkRedis } from '@complyos/runtime/redis';
import { jobStore, makeQueue } from '@complyos/runtime/jobs';
import { authStore } from '@complyos/runtime/auth';
import { createSmtpMailer } from '@complyos/runtime/mail';
import { rangeBreachChecker, securityStore, useBreachChecker } from '@complyos/runtime/security';
import { resolveTenantContext } from '@complyos/runtime/authorization';
import { workspaceStore } from '@complyos/runtime/workspace';
import { connectProvider, GITHUB_CHECKS } from '@complyos/runtime/github';
import { governanceApi } from '@complyos/runtime/governance-api';
import { organizationStore } from '@complyos/runtime/organizations';
import { businessUnitStore } from '@complyos/runtime/business-units';
import { departmentStore } from '@complyos/runtime/departments';
import { locationStore } from '@complyos/runtime/locations';
import { frameworkStore } from '@complyos/runtime/frameworks';
import { controlStore } from '@complyos/runtime/controls';
import { controlWorkflowStore } from '@complyos/runtime/control-workflows';
import { requirementPackStore } from '@complyos/runtime/requirement-packs';
import { programStore } from '@complyos/runtime/programs';
import { riskStore } from '@complyos/runtime/risks';
import { assetStore } from '@complyos/runtime/assets';
import { vendorStore } from '@complyos/runtime/vendors';
import { findingStore } from '@complyos/runtime/findings';
import { taskStore } from '@complyos/runtime/tasks';
import { policyStore } from '@complyos/runtime/policies';
import { auditStore } from '@complyos/runtime/audits';
import { administrationStore } from '@complyos/runtime/administration';
import { fileStore } from '@complyos/runtime/files';
import { evidenceStore } from '@complyos/runtime/evidence';
import { assessmentStore } from '@complyos/runtime/assessments';
import { capaStore } from '@complyos/runtime/capa';
import { riskWorkflowStore } from '@complyos/runtime/risk-workflows';
import { policyContentStore } from '@complyos/runtime/policy-content';
import { policyPublishingStore } from '@complyos/runtime/policy-publishing';
import { assetWorkflowStore } from '@complyos/runtime/asset-workflows';
import { vendorWorkflowStore } from '@complyos/runtime/vendor-workflows';
import { workforceStore } from '@complyos/runtime/workforce';
import { auditWorkspaceStore } from '@complyos/runtime/audit-workspace';
import { scoringDashboardStore } from '@complyos/runtime/scoring-dashboard';
import { notificationSearchStore } from '@complyos/runtime/notifications-search';
import { reportImportStore } from '@complyos/runtime/reports-imports';
import { exportImportHandlers } from '@complyos/runtime/exports-import-handlers';
import { integrationStore } from '@complyos/runtime/integrations-identity';
import { securityIngestStore } from '@complyos/runtime/security-ingest';
import { automatedCheckStore } from '@complyos/runtime/automated-checks';
import { platformFoundationStore } from '@complyos/runtime/platform-foundation';
const logger = createLogger();
try {
  const env = loadEnvironment();
  const db = createDatabase(env.databaseUrl);
  const producer = makeQueue(env.redisUrl, env.queuePrefix);
  const store = jobStore(db, producer.queue, env.queuePrefix);
  if (env.passwordBreachCheck) useBreachChecker(rangeBreachChecker());
  const integrations = integrationStore(db, env.auth.accessSecret, connectProvider, GITHUB_CHECKS);
  const auth = authStore(db, env.auth, { mailer: createSmtpMailer(env.smtp), webOrigin: env.webOrigin });
  const security = securityStore(db, env.auth.accessSecret);
  const app = createApp({
    access: (userId, sessionId) => resolveTenantContext(db, userId, sessionId), publicHosts: env.publicHosts, trustProxy: env.trustProxy, workspace: workspaceStore(db),
    checkDatabase: () => db.query('SELECT 1'), checkRedis: () => checkRedis(env.redisUrl),
    submitJob: store.submit, listJobs: store.list, logger, webOrigin: env.webOrigin, nodeEnv: env.nodeEnv, auth, security, governance: governanceApi(db), organizations: organizationStore(db), businessUnits: businessUnitStore(db), departments: departmentStore(db), locations: locationStore(db), frameworks: frameworkStore(db), controls: controlStore(db), programs: programStore(db), risks: riskStore(db), riskWorkflows: riskWorkflowStore(db), assets: assetStore(db), assetWorkflows: assetWorkflowStore(db), vendors: vendorStore(db), vendorWorkflows: vendorWorkflowStore(db), workforce: workforceStore(db), findings: findingStore(db), tasks: taskStore(db), capas: capaStore(db), policies: policyStore(db), policyContent: policyContentStore(db), policyPublishing: policyPublishingStore(db), audits: auditStore(db), auditWorkspace: auditWorkspaceStore(db), scoringDashboard: scoringDashboardStore(db), notificationSearch: notificationSearchStore(db), reportsImports: reportImportStore(db), exportImports: exportImportHandlers(db), administration: administrationStore(db), files: fileStore(db,env.files), evidence: evidenceStore(db), assessments: assessmentStore(db), controlWorkflows: controlWorkflowStore(db), requirementPacks: requirementPackStore(db), integrations, securityIngest: securityIngestStore(db), automatedChecks: automatedCheckStore(db, { runner: integrations, files: env.files }), foundation: platformFoundationStore(db), authConfig: env.auth,
  });
  const server = app.listen(env.port, env.host, () => logger.info({ port: env.port, host: env.host }, 'ComplyOS API started.'));
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    const deadline = setTimeout(() => process.exit(1), 10000);
    deadline.unref();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await producer.close();
    await db.end();
    clearTimeout(deadline);
  };
  server.on('error', () => { logger.error('API startup failed. Check the configured port.'); void shutdown(); process.exitCode = 1; });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void shutdown().catch(() => { logger.error('API shutdown failed.'); process.exitCode = 1; }); });
} catch (error) {
  logger.error(error instanceof ConfigurationError ? error.message : 'API configuration could not be loaded.');
  process.exitCode = 1;
}
