import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import type { ApiErrorResponse } from '@complyos/contracts';
import type { createLogger } from '@complyos/runtime/logger';
import { InvalidCredentials, type AccessIdentity, type AuthConfig, verifyAccessToken } from '@complyos/runtime/auth';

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
export function errorHandler(logger: ReturnType<typeof createLogger>): ErrorRequestHandler {
  return (error: unknown, _request, response, _next) => {
    let safe = error instanceof HttpError ? error : new HttpError(500, 'INTERNAL_ERROR', 'Something went wrong. Please retry.');
    const type = (error as { type?: string } | null)?.type;
    if (type === 'entity.parse.failed') safe = new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
    if (type === 'entity.too.large') safe = new HttpError(413, 'BODY_TOO_LARGE', 'Request body exceeds 16 KB.');
    if (safe.status >= 500) logger.error({ requestId: response.locals.requestId, code: safe.code }, 'request failed');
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
  return async (request, response, next) => {
    if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)) throw new HttpError(400, 'VALIDATION_ERROR', 'Send a JSON object.');
    const body = plainToInstance(Dto, request.body);
    const errors = await validate(body, { whitelist: true, forbidNonWhitelisted: true, forbidUnknownValues: true, validationError: { target: false, value: false } });
    if (errors.length) throw new HttpError(400, 'VALIDATION_ERROR', 'Check the highlighted fields.', fieldsFor(errors));
    response.locals.body = body;
    next();
  };
}
export function createRateLimiter(limit: number, windowMs: number, now = () => Date.now()): RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (request, _response, next) => {
    const key = `${request.ip}:${request.path}`; const time = now(); const current = buckets.get(key);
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
