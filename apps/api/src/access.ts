import type { RequestHandler } from 'express';
import { hasAny } from '@complyos/runtime/authorization';
import { PERMISSIONS, STAFF_PERMISSIONS, type PermissionKey } from '@complyos/runtime/roles';
import { HttpError } from './http.js';

/**
 * Who may call each API route. This is the first gate: it decides by role alone. The stores then decide by record,
 * for example that an employee only sees their own tasks. A route that is not listed here is refused.
 */
type Rule = 'PUBLIC' | 'SIGNED_IN' | readonly PermissionKey[];
const ID = '[^/]+';
const ANY_MEMBER = PERMISSIONS;
const STAFF = STAFF_PERMISSIONS;
const PEOPLE = [...STAFF_PERMISSIONS, 'workspace:read'] as const;
const VENDOR = [...STAFF_PERMISSIONS, 'vendor_portal:access'] as const;
const OWNER = ['organization:manage'] as const;
const ADMIN = ['organization:manage', 'users:manage'] as const;

const RULES: Array<[methods: string, path: string, rule: Rule]> = [
  // Checked by their own token, or only present in development.
  ['POST', `ingest/${ID}`, 'PUBLIC'],
  ['GET POST', 'setup/jobs', 'PUBLIC'],
  // Work before an organization is chosen. The stores check membership or platform administration.
  ['GET POST', 'organizations', 'SIGNED_IN'],
  ['GET PATCH', `organizations/${ID}`, 'SIGNED_IN'],
  ['GET', 'platform/organizations', 'SIGNED_IN'],
  ['POST', `platform/organizations/${ID}/disable`, 'SIGNED_IN'],
  ['PUT', `platform/organizations/${ID}/subscription`, 'SIGNED_IN'],
  ['POST', `platform/organizations/${ID}/enable`, 'SIGNED_IN'],
  ['GET POST', 'platform/support-access', 'SIGNED_IN'],
  ['GET', `platform/support-access/${ID}/[a-z-]+`, 'SIGNED_IN'],
  ['GET', 'platform/health', OWNER],
  // Everybody with an active membership.
  ['GET POST', 'notifications.*', ANY_MEMBER],
  ['GET PUT', 'notification-preferences', ANY_MEMBER],
  ['GET', 'workspace/counts', ANY_MEMBER],
  // Vendors and external auditors.
  ['GET', 'vendor-portal/assessments', VENDOR],
  ['GET', `vendor-assessments/${ID}`, VENDOR],
  ['PUT', `vendor-assessments/${ID}/responses`, VENDOR],
  ['POST', `vendor-assessments/${ID}/submit`, VENDOR],
  ['POST', 'vendor-documents', VENDOR],
  ['GET', 'external-auditor/workspace', ['auditor_portal:access']],
  // Everybody who works here. The stores limit employees to their own work.
  ['GET', '(home|my-work|calendar/events|policy-library|my/.*)', PEOPLE],
  ['GET', 'approvals', PEOPLE],
  ['POST', `approvals/${ID}/transition`, PEOPLE],
  ['GET', `policy-versions/${ID}/(read|export/${ID})`, PEOPLE],
  ['POST', `policy-versions/${ID}/acknowledge`, PEOPLE],
  ['POST', `training-assignments/${ID}/complete`, PEOPLE],
  ['GET POST PATCH', 'employee-reports.*', PEOPLE],
  ['GET POST PATCH', 'comments.*', PEOPLE],
  ['GET', 'tasks/options', STAFF],
  ['GET', `tasks(/${ID})?`, PEOPLE],
  ['POST', `tasks/${ID}/(transition|checklist|attachments)`, PEOPLE],
  ['PUT', `tasks/${ID}/checklist/${ID}`, PEOPLE],
  ['POST', `evidence/${ID}/review`, STAFF],
  ['GET POST PATCH DELETE', 'evidence(/.*)?', PEOPLE],
  ['GET', 'evidence-requests', PEOPLE],
  ['POST', `evidence-requests/${ID}/fulfill`, PEOPLE],
  ['GET', `assessments(/${ID})?`, PEOPLE],
  ['PUT', `assessments/${ID}/responses`, PEOPLE],
  ['POST', `assessment-responses/${ID}/(submit|na-request)`, PEOPLE],
  // Administration.
  ['GET', 'audit-logs', ADMIN],
  ['GET POST PUT', 'admin/.*', ADMIN],
  ['GET', 'integrations', STAFF],
  ['POST PUT DELETE', 'integrations.*', OWNER],
  ['GET POST', 'workflows', OWNER],
  // Registers and everything else that belongs to the compliance team.
  ['GET POST PUT PATCH DELETE', '(business-units|departments|locations|frameworks|framework-versions|framework-migrations|controls|control-implementations|control-mappings|programs|risks|risk-scale|risk-treatments|risk-acceptances|assets|asset-relationships|vendors|vendor-questionnaire-templates|vendor-assessments|vendor-document-requests|findings|tasks|capas|capa-actions|policies|policy-templates|policy-versions|policy-changes|audits|audit-requests|audit-interviews|audit-tests|audit-management-responses|auditor-access-grants|evidence-requests|assessment-templates|assessments|assessment-responses|training-assignments|automated-checks|dashboard|search|lookups|reports|imports|exports|versions|tags|idempotency)(/.*)?', STAFF],
];
const compiled = RULES.map(([methods, path, rule]) => ({ methods: new Set(methods.split(' ')), pattern: new RegExp(`^/${path}/?$`, 'i'), rule }));

/** `path` starts after /api/v1. */
export function accessRule(method: string, path: string): Rule | null {
  return compiled.find(entry => entry.methods.has(method === 'HEAD' ? 'GET' : method) && entry.pattern.test(path))?.rule ?? null;
}
export function requireAccess(authenticate: RequestHandler, permissionsOf: (userId: string, sessionId: string) => Promise<{ permissions: string[] }>): RequestHandler {
  return (request, response, next) => {
    const rule = accessRule(request.method, request.path);
    if (rule === 'PUBLIC') return next();
    void authenticate(request, response, async (failure?: unknown) => {
      if (failure) return next(failure);
      if (rule === 'SIGNED_IN') return next();
      try {
        const { userId, sessionId } = response.locals.auth as { userId: string; sessionId: string };
        const context = await permissionsOf(userId, sessionId);
        if (!rule || !hasAny(context, ...rule)) throw new HttpError(403, 'FORBIDDEN', 'Your role does not include this. Ask an organization owner if you need it.');
        next();
      } catch (error) { next(error); }
    });
  };
}
