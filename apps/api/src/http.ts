import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, Request, RequestHandler, Response } from 'express';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import type { ApiErrorResponse } from '@complyos/contracts';
import type { createLogger } from '@complyos/runtime/logger';
import { InvalidCredentials, InvalidInvitationToken, InvitationConflict, InvitationForbidden, type AccessIdentity, type AuthConfig, verifyAccessToken } from '@complyos/runtime/auth';
import { AdministrationConflict } from '@complyos/runtime/administration';
import { AssessmentConflict } from '@complyos/runtime/assessments';
import { AssetWorkflowConflict } from '@complyos/runtime/asset-workflows';
import { AuditWorkspaceConflict } from '@complyos/runtime/audit-workspace';
import { AuditDomainConflict } from '@complyos/runtime/audits';
import { MfaSetupRequired, TenantAccessDenied } from '@complyos/runtime/authorization';
import { CapaConflict } from '@complyos/runtime/capa';
import { DomainConflict } from '@complyos/runtime/control-workflows';
import { EvidenceConflict } from '@complyos/runtime/evidence';
import { FileSecurityError } from '@complyos/runtime/files';
import { ApprovalRequired, ConcurrencyConflict } from '@complyos/runtime/governance';
import { ProviderError } from '@complyos/runtime/integrations-identity';
import { FoundationConflict } from '@complyos/runtime/platform-foundation';
import { PolicyDomainConflict } from '@complyos/runtime/policies';
import { PolicyContentConflict } from '@complyos/runtime/policy-content';
import { ProgramDomainConflict } from '@complyos/runtime/programs';
import { ImportParseError } from '@complyos/runtime/reports-imports';
import { RequirementPackError } from '@complyos/runtime/requirement-packs';
import { RiskWorkflowConflict } from '@complyos/runtime/risk-workflows';
import { SecurityPolicyError } from '@complyos/runtime/security';
import { TaskConflict } from '@complyos/runtime/tasks';
import { VendorWorkflowConflict } from '@complyos/runtime/vendor-workflows';
import { VendorDomainConflict } from '@complyos/runtime/vendors';
import { WorkflowInvalid, WorkflowPending } from '@complyos/runtime/workflows';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string[]>) { super(message); }
}
export function requestLogging(logger: ReturnType<typeof createLogger>): RequestHandler {
  return (request, response, next) => {
    const requestId = randomUUID(); const traceId=request.get('X-Trace-Id')?.match(/^[a-zA-Z0-9_-]{8,100}$/)?.[0]??requestId;
    response.locals.requestId = requestId;
    response.locals.traceId = traceId;
    response.setHeader('X-Request-Id', requestId);
    response.setHeader('X-Trace-Id', traceId);
    const start = performance.now();
    response.on('finish', () => logger.info({ requestId,traceId, method: request.method, route: request.route?.path ?? 'unmatched', status: response.statusCode, durationMs: Math.round(performance.now() - start) }, 'request completed'));
    next();
  };
}
/** Every known failure from the runtime gets a status that says what happened. Only real faults become 500. */
export function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  const { type, code, message = '' } = (error ?? {}) as { type?: string; code?: string; message?: string };
  if (type === 'entity.parse.failed') return new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  if (type === 'entity.too.large') return new HttpError(413, 'BODY_TOO_LARGE', 'This is too large to save. Shorten it or use a smaller file.');
  if (error instanceof MfaSetupRequired) return new HttpError(403, 'MFA_SETUP_REQUIRED', 'Your organization requires two-step sign-in. Set it up to continue.');
  if (error instanceof TenantAccessDenied) return new HttpError(403, 'FORBIDDEN', message || 'You do not have access to this record or action.');
  if (error instanceof ConcurrencyConflict) return new HttpError(409, 'CONCURRENCY_CONFLICT', message || 'Someone else changed this record. Reload it and try again.');
  if (error instanceof SecurityPolicyError || error instanceof FileSecurityError || error instanceof ImportParseError || error instanceof RequirementPackError || error instanceof WorkflowInvalid) return new HttpError(400, 'VALIDATION_ERROR', message, (error as { fields?: Record<string, string[]> }).fields);
  if (error instanceof ApprovalRequired) return new HttpError(409, 'APPROVAL_REQUIRED', message);
  if (error instanceof InvitationForbidden) return new HttpError(403, 'FORBIDDEN', 'You cannot manage invitations for this organization.');
  if (error instanceof InvalidInvitationToken) return new HttpError(404, 'INVITATION_NOT_FOUND', 'This invitation is no longer valid.');
  if (error instanceof InvalidCredentials) return new HttpError(400, 'INVALID_CREDENTIALS', 'The password is not correct.');
  if (error instanceof ProviderError) return new HttpError(error.status, 'PROVIDER_ERROR', message);
  // The modules' own conflict types all carry a sentence written for the reader.
  if (error instanceof Error && CONFLICTS.some(type => error instanceof type)) return new HttpError(409, 'INVALID_STATE', message);
  if (error instanceof TypeError && error.stack?.includes('runtime') && /\.$/.test(message)) return new HttpError(400, 'VALIDATION_ERROR', message);
  if (code === '22P02' || code === '22007' || code === '22008') return new HttpError(400, 'VALIDATION_ERROR', 'An ID, number or date in this request is not valid.');
  if (code === '23505') return new HttpError(409, 'ALREADY_EXISTS', 'A record with the same reference or name already exists.');
  if (code === '23503') return new HttpError(400, 'VALIDATION_ERROR', 'A linked record does not exist or is still in use.');
  if (code === '23514' || code === '23502') return new HttpError(400, 'VALIDATION_ERROR', 'One of the values is not allowed here.');
  return new HttpError(500, 'INTERNAL_ERROR', 'Something went wrong. Please retry.');
}
const CONFLICTS = [AdministrationConflict, AssessmentConflict, AssetWorkflowConflict, AuditWorkspaceConflict, CapaConflict, DomainConflict, EvidenceConflict, FoundationConflict, InvitationConflict, PolicyContentConflict, ProgramDomainConflict, RiskWorkflowConflict, TaskConflict, VendorWorkflowConflict, AuditDomainConflict, PolicyDomainConflict, VendorDomainConflict, WorkflowPending];
export function errorHandler(logger: ReturnType<typeof createLogger>): ErrorRequestHandler {
  return (error: unknown, _request, response, _next) => {
    const safe = toHttpError(error);
    if (response.headersSent) { response.destroy(); return; }
    // The cause goes to the server log only. PostgreSQL messages name columns, never row contents.
    if (safe.status >= 500) logger.error({ requestId: response.locals.requestId, code: safe.code, route: _request.route?.path, cause: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 500) : 'unknown', at: error instanceof Error ? error.stack?.split('\n').find((line, index) => index && !line.includes('node_modules') && !line.includes('node:'))?.trim() : undefined }, 'request failed');
    const body: ApiErrorResponse = { error: { code: safe.code, message: safe.message, ...(safe.fields ? { fields: safe.fields } : {}) }, requestId: response.locals.requestId };
    response.status(safe.status).json(body);
  };
}
function fieldsFor(errors: ValidationError[], parent = ''): Record<string, string[]> {
  return errors.reduce<Record<string, string[]>>((fields, error) => {
    const name = parent ? parent + '.' + error.property : error.property;
    if (error.constraints) fields[name] = Object.values(error.constraints);
    return Object.assign(fields, fieldsFor(error.children ?? [], name));
  }, Object.create(null) as Record<string, string[]>);
}
export function validateBody<T extends object>(Dto: ClassConstructor<T>): RequestHandler {
  const check: RequestHandler = async (request, response, next) => {
    if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) throw new HttpError(400, 'VALIDATION_ERROR', 'Send a JSON object.');
    const body = plainToInstance(Dto, request.body);
    const errors = await validate(body, { whitelist: true, forbidNonWhitelisted: true, forbidUnknownValues: true, validationError: { target: false, value: false } });
    if (errors.length) throw new HttpError(400, 'VALIDATION_ERROR', 'Check the highlighted fields.', fieldsFor(errors));
    response.locals.body = body;
    next();
  };
  // The API description reads the rules from here.
  return Object.assign(check, { dto: Dto });
}
export function createRateLimiter(limit: number, windowMs: number, now = () => Date.now()): RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (request, _response, next) => {
    const key = `${request.ip}:${request.path}`; const time = now();
    if (buckets.size > 5000) for (const [old, bucket] of buckets) if (bucket.resetAt <= time) buckets.delete(old);
    const current = buckets.get(key);
    if (!current || current.resetAt <= time) { buckets.set(key, { count: 1, resetAt: time + windowMs }); return next(); }
    current.count += 1;
    if (current.count > limit) return next(new HttpError(429, 'RATE_LIMITED', 'Too many attempts. Wait before trying again.'));
    next();
  };
}
export function authenticateAccessToken(config: AuthConfig, validate?: (identity: AccessIdentity) => Promise<void>): RequestHandler {
  return async (request, response, next) => {
    const authorization = request.get('Authorization');
    if (!authorization?.startsWith('Bearer ') || authorization.length <= 7) return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required.'));
    if (response.locals.auth) return next();
    try {
      response.locals.auth = await verifyAccessToken(config, authorization.slice(7)) satisfies AccessIdentity;
      await validate?.(response.locals.auth as AccessIdentity);
      next();
    } catch (error) {
      if (error instanceof InvalidCredentials) return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required.'));
      next(error);
    }
  };
}
export function parseJobQuery(query: Record<string, unknown>) {
  const allowed = ['page', 'limit', 'sort', 'direction', 'status'];
  const fields: Record<string, string[]> = Object.create(null);
  for (const key of Object.keys(query)) if (!allowed.includes(key)) fields[key] = ['Unknown query parameter.'];
  const integer = (key: string, fallback: number, max: number) => {
    const input = query[key];
    if (input === undefined) return fallback;
    if (typeof input !== 'string' || !/^[1-9]\d*$/.test(input) || Number(input) > max) { fields[key] = ['Must be an integer from 1 to ' + max + '.']; return fallback; }
    return Number(input);
  };
  const page = integer('page', 1, 10000);
  const limit = integer('limit', 20, 100);
  const sort = query.sort ?? 'createdAt';
  const direction = query.direction ?? 'desc';
  const status = query.status;
  if (!['createdAt', 'label', 'status'].includes(sort as string)) fields.sort = ['Choose createdAt, label or status.'];
  if (!['asc', 'desc'].includes(direction as string)) fields.direction = ['Choose asc or desc.'];
  if (status !== undefined && !['QUEUED', 'RETRYING', 'COMPLETED', 'FAILED'].includes(status as string)) fields.status = ['Unknown job status.'];
  if (Object.keys(fields).length) throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid query parameters.', fields);
  return { page, limit, sort: sort as 'createdAt' | 'label' | 'status', direction: direction as 'asc' | 'desc', status: status as string | undefined };
}

/**
 * Sends a generated or stored file. The name always travels in X-File-Name.
 * The app's own page fetches files with a token and saves them itself. For those requests Content-Disposition is left out,
 * because download managers on people's computers intercept it and the page then never receives the file.
 */
export function sendFile(request: Request, response: Response, file: { filename: string; mimeType: string; data: unknown }) {
  const fromPage = Boolean(request.get('Origin')) || request.get('Sec-Fetch-Dest') === 'empty', name = encodeURIComponent(file.filename);
  response.setHeader('Content-Type', file.mimeType);
  response.setHeader('X-File-Name', name);
  if (!fromPage) response.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${name}`);
  response.send(file.data);
}
