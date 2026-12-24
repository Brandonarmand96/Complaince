import type express from 'express';
import type { RequestHandler } from 'express';
import type { WorkspaceDependencies } from './app.js';
import { AuditAssignmentDto, ChangePasswordDto, CheckPatchDto, ControlOwnerDto, EmployeeReportStatusDto, RetestDto, RiskLinkDto, TaskRemoveDto } from './dto.js';
import { HttpError, validateBody } from './http.js';

type Handler = (user: { userId: string; sessionId: string }, request: express.Request, response: express.Response) => Promise<unknown>;

/** Routes whose errors all go through `toHttpError`, so they need no handling of their own. */
export function registerWorkspaceRoutes(app: express.Express, deps: WorkspaceDependencies, requireAuth: RequestHandler, strictLimit: RequestHandler) {
  const need = <T>(service: T | undefined): T => { if (!service) throw new HttpError(503, 'SERVICE_UNAVAILABLE', 'This service is not available right now.'); return service; };
  const route = (handler: Handler, status = 200): RequestHandler => async (request, response) => {
    const body = await handler(response.locals.auth as { userId: string; sessionId: string }, request, response);
    if (response.headersSent) return;
    if (body === null) throw new HttpError(404, 'NOT_FOUND', 'This record does not exist.');
    response.status(status).json(body);
  };
  const id = (request: express.Request, name = 'id') => { const value = String(request.params[name]); if (!/^[0-9a-f-]{36}$/i.test(value)) throw new HttpError(400, 'VALIDATION_ERROR', 'The ID is not valid.'); return value; };
  const text = (request: express.Request, name: string) => { const value = request.query[name]; return typeof value === 'string' && value ? value : undefined; };
  const day = (value: string | undefined, fallback: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;
  const page = (request: express.Request) => Math.min(10_000, Math.max(1, Math.floor(Number(request.query.page)) || 1));

  // Home, search and pickers
  app.get('/api/v1/home', requireAuth, route(u => need(deps.workspace).home(u.userId, u.sessionId)));
  app.get('/api/v1/my-work', requireAuth, route(u => need(deps.workspace).myWork(u.userId, u.sessionId)));
  app.get('/api/v1/approvals', requireAuth, route(u => need(deps.workspace).approvals(u.userId, u.sessionId)));
  app.get('/api/v1/workspace/counts', requireAuth, route(u => need(deps.workspace).counts(u.userId, u.sessionId)));
  app.get('/api/v1/calendar/events', requireAuth, route((u, request) => {
    const now = new Date(), month = (offset: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
    return need(deps.workspace).calendar(u.userId, u.sessionId, { from: day(text(request, 'from'), month(0)), to: day(text(request, 'to'), month(3)) });
  }));
  app.get('/api/v1/search', requireAuth, route((u, request) => need(deps.workspace).search(u.userId, u.sessionId, { q: (text(request, 'q') ?? '').slice(0, 200), type: text(request, 'type'), page: page(request) })));
  app.get('/api/v1/lookups/:type', requireAuth, route((u, request) => need(deps.workspace).lookup(u.userId, u.sessionId, String(request.params.type), { q: text(request, 'q')?.slice(0, 200), id: text(request, 'id') })));

  // Notifications
  app.get('/api/v1/notifications', requireAuth, route((u, request) => need(deps.notificationSearch).list(u.userId, u.sessionId, { page: page(request), unread: request.query.unread === 'true', category: text(request, 'category') })));
  app.post('/api/v1/notifications/read-all', requireAuth, route(u => need(deps.notificationSearch).readAll(u.userId, u.sessionId)));

  // Risks, assets and vendors
  app.get('/api/v1/risks/:id/workspace', requireAuth, route((u, request) => need(deps.riskWorkflows).workspace(u.userId, u.sessionId, id(request))));
  app.delete('/api/v1/risks/:id/links', requireAuth, validateBody(RiskLinkDto), route((u, request, response) => { const body = response.locals.body as RiskLinkDto; return need(deps.riskWorkflows).unlink(u.userId, u.sessionId, id(request), body.type, body.resourceId); }));
  app.get('/api/v1/assets/:id/workspace', requireAuth, route((u, request) => need(deps.assetWorkflows).workspace(u.userId, u.sessionId, id(request))));
  app.delete('/api/v1/asset-relationships/:id', requireAuth, route((u, request) => need(deps.assetWorkflows).unrelate(u.userId, u.sessionId, id(request))));
  app.get('/api/v1/vendors/:id/workspace', requireAuth, route((u, request) => need(deps.vendorWorkflows).vendorWorkspace(u.userId, u.sessionId, id(request))));
  app.get('/api/v1/vendor-questionnaire-templates', requireAuth, route(u => need(deps.vendorWorkflows).templates(u.userId, u.sessionId)));
  app.post('/api/v1/vendor-assessments/:id/submit', requireAuth, route((u, request) => need(deps.vendorWorkflows).submit(u.userId, u.sessionId, id(request))));

  // Controls
  app.get('/api/v1/control-implementations/:id/workspace', requireAuth, route((u, request) => need(deps.controlWorkflows).workspace(u.userId, u.sessionId, id(request))));
  app.delete('/api/v1/control-implementations/:id/owners', requireAuth, validateBody(ControlOwnerDto), route((u, request, response) => need(deps.controlWorkflows).removeOwner(u.userId, u.sessionId, id(request), response.locals.body as ControlOwnerDto)));
  app.put('/api/v1/control-implementations/:id/retest', requireAuth, validateBody(RetestDto), route((u, request, response) => need(deps.controlWorkflows).saveRetest(u.userId, u.sessionId, id(request), (response.locals.body as RetestDto).intervalDays ?? null)));

  // Evidence and assessments
  app.get('/api/v1/evidence-requests', requireAuth, route(u => need(deps.evidence).requests(u.userId, u.sessionId)));
  app.post('/api/v1/evidence-requests/:id/cancel', requireAuth, route((u, request) => need(deps.evidence).cancelRequest(u.userId, u.sessionId, id(request))));
  app.post('/api/v1/assessment-templates/:id/publish', requireAuth, route((u, request, response) => need(deps.assessments).publishTemplate(u.userId, u.sessionId, id(request), response.locals.requestId)));

  // Findings, corrective actions, tasks and audits
  app.delete('/api/v1/tasks/:id/links', requireAuth, validateBody(TaskRemoveDto), route((u, request, response) => { const body = response.locals.body as TaskRemoveDto; return need(deps.tasks).remove(u.userId, u.sessionId, id(request), body.kind, body.resourceId); }));
  app.post('/api/v1/findings/:id/return', requireAuth, route((u, request) => need(deps.findings).returnForWork(u.userId, u.sessionId, id(request))));
  app.post('/api/v1/capas/:id/submit', requireAuth, route((u, request) => need(deps.capas).submitPlan(u.userId, u.sessionId, id(request))));
  app.post('/api/v1/capas/:id/return', requireAuth, route((u, request) => need(deps.capas).returnPlan(u.userId, u.sessionId, id(request))));
  app.get('/api/v1/audits/:id/workspace', requireAuth, route((u, request) => need(deps.auditWorkspace).workspace(u.userId, u.sessionId, id(request))));
  app.delete('/api/v1/audits/:id/team', requireAuth, validateBody(AuditAssignmentDto), route((u, request, response) => need(deps.auditWorkspace).unassign(u.userId, u.sessionId, id(request), response.locals.body as AuditAssignmentDto)));
  app.delete('/api/v1/auditor-access-grants/:id', requireAuth, route((u, request) => need(deps.auditWorkspace).revokeGrant(u.userId, u.sessionId, id(request))));

  // Policies
  app.get('/api/v1/policy-library', requireAuth, route(u => need(deps.policyPublishing).library(u.userId, u.sessionId)));
  app.get('/api/v1/policies/:id/versions', requireAuth, route((u, request) => need(deps.policyPublishing).versions(u.userId, u.sessionId, id(request))));
  app.get('/api/v1/policy-versions/compare', requireAuth, route((u, request) => need(deps.policyPublishing).compare(u.userId, u.sessionId, text(request, 'leftId') ?? '', text(request, 'rightId') ?? '')));
  app.get('/api/v1/policy-versions/:id', requireAuth, route((u, request) => need(deps.policyPublishing).version(u.userId, u.sessionId, id(request))));
  app.get('/api/v1/policy-templates', requireAuth, route(u => need(deps.policyContent).templates(u.userId, u.sessionId)));

  // People
  app.get('/api/v1/training-assignments', requireAuth, route(u => need(deps.workforce).allTraining(u.userId, u.sessionId)));
  app.get('/api/v1/employee-reports', requireAuth, route(u => need(deps.workforce).reports(u.userId, u.sessionId)));
  app.get('/api/v1/employee-reports/reviewers', requireAuth, route(u => need(deps.workforce).reviewers(u.userId, u.sessionId)));
  app.patch('/api/v1/employee-reports/:id', requireAuth, validateBody(EmployeeReportStatusDto), route((u, request, response) => need(deps.workforce).updateReport(u.userId, u.sessionId, id(request), (response.locals.body as EmployeeReportStatusDto).status)));

  // Data
  app.get('/api/v1/imports', requireAuth, route(u => need(deps.reportsImports).imports(u.userId, u.sessionId)));
  app.get('/api/v1/imports/targets', requireAuth, route(u => need(deps.reportsImports).importTargets(u.userId, u.sessionId)));

  // Connections and checks
  app.post('/api/v1/integrations/:id/test', requireAuth, route((u, request) => need(deps.integrations).test(u.userId, u.sessionId, id(request))));
  app.get('/api/v1/automated-checks', requireAuth, route(u => need(deps.automatedChecks).list(u.userId, u.sessionId)));
  app.patch('/api/v1/automated-checks/:id', requireAuth, validateBody(CheckPatchDto), route((u, request, response) => need(deps.automatedChecks).update(u.userId, u.sessionId, id(request), response.locals.body as CheckPatchDto)));
  app.get('/api/v1/automated-checks/:id/results', requireAuth, route((u, request) => need(deps.automatedChecks).results(u.userId, u.sessionId, id(request))));
  app.post('/api/v1/automated-checks/:id/run', requireAuth, route((u, request) => need(deps.automatedChecks).run(u.userId, u.sessionId, id(request))));
  app.post('/api/v1/admin/support-access/:id/revoke', requireAuth, route((u, request, response) => need(deps.administration).revokeSupport(u.userId, u.sessionId, id(request), response.locals.requestId)));
  app.post('/api/v1/platform/organizations/:id/enable', requireAuth, route((u, request, response) => need(deps.administration).enableOrganization(u.userId, id(request), response.locals.requestId)));
  app.get('/api/v1/platform/support-access', requireAuth, route(u => need(deps.administration).mySupportRequests(u.userId)));
  app.get('/api/v1/platform/support-access/:id/:resource', requireAuth, route((u, request, response) => need(deps.administration).supportView(u.userId, id(request), String(request.params.resource), response.locals.requestId)));
  app.get('/api/v1/admin/mfa-resets', requireAuth, route(u => deps.security.mfaResetRequests(u.userId, u.sessionId)));

  // Account and invitations
  app.get('/invitations', requireAuth, route((u, request) => { const organizationId = text(request, 'organizationId'); if (!organizationId) throw new HttpError(400, 'VALIDATION_ERROR', 'Organization ID is required.'); return deps.auth.invitations(u.userId, organizationId); }));
  app.delete('/invitations/:id', requireAuth, route((u, request) => deps.auth.revokeInvitation(u.userId, id(request))));
  app.post('/auth/password', strictLimit, requireAuth, validateBody(ChangePasswordDto), route((u, _request, response) => deps.auth.changePassword(u.userId, u.sessionId, response.locals.body as ChangePasswordDto)));
  app.post('/auth/sessions/revoke-others', requireAuth, route(u => deps.auth.revokeOtherSessions(u.userId, u.sessionId)));
  app.get('/files/limits', requireAuth, route(async () => need(deps.files).limits()));
  app.post('/files/:id/rescan', requireAuth, route((u, request) => need(deps.files).rescan(u.userId, u.sessionId, id(request))));
}
