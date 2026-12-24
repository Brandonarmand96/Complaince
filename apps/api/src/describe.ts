import type { Express, RequestHandler } from 'express';
import type { ClassConstructor } from 'class-transformer';
import { getMetadataStorage } from 'class-validator';
import { openapi } from './openapi.js';

type Schema = Record<string, unknown>;
const TYPES: Record<string, Schema> = {
  isString: { type: 'string' }, isEmail: { type: 'string', format: 'email' }, isUuid: { type: 'string', format: 'uuid' }, isUrl: { type: 'string', format: 'uri' }, isDateString: { type: 'string', format: 'date' }, isIso8601: { type: 'string', format: 'date-time' },
  isInt: { type: 'integer' }, isNumber: { type: 'number' }, isBoolean: { type: 'boolean' }, isObject: { type: 'object' }, nestedValidation: { type: 'object' },
};
const LIMITS: Record<string, string> = { min: 'minimum', max: 'maximum', minLength: 'minLength', maxLength: 'maxLength', arrayMinSize: 'minItems', arrayMaxSize: 'maxItems' };

/** The shape of a request body, read from the rules that check it. */
function bodySchema(Dto: ClassConstructor<object>): Schema {
  const rules = getMetadataStorage().getTargetValidationMetadatas(Dto, '', true, false), properties: Record<string, Schema> = {}, optional = new Set<string>();
  for (const name of new Set(rules.map(rule => rule.propertyName))) {
    const own: Schema = {}, items: Schema = {};
    let list = false;
    for (const rule of rules.filter(item => item.propertyName === name)) {
      const kind = rule.type === 'customValidation' ? rule.name ?? '' : rule.type, [first, second] = rule.constraints ?? [], into = rule.each ? items : own;
      if (kind === 'isOptional' || kind === 'conditionalValidation') optional.add(name);
      else if (kind === 'isArray') list = true;
      else if (kind === 'isIn') into.enum = first;
      else if (kind === 'isEnum') into.enum = second ?? Object.values(first as object);
      else if (kind === 'matches') into.pattern = first instanceof RegExp ? first.source : String(first);
      else if (kind === 'isLength') Object.assign(into, { minLength: first, ...second === undefined ? {} : { maxLength: second } });
      else if (LIMITS[kind]) into[LIMITS[kind]] = first;
      else if (TYPES[kind]) Object.assign(into, TYPES[kind]);
      if (rule.each) list = true;
    }
    properties[name] = list ? { ...own, type: 'array', items } : own;
  }
  const required = Object.keys(properties).filter(name => !optional.has(name));
  return { type: 'object', additionalProperties: false, properties, ...required.length ? { required } : {} };
}

interface Layer { route?: { path: string; stack: Array<{ method?: string; handle: RequestHandler & { dto?: ClassConstructor<object> } }> } }

/** Describes every route that is registered. What openapi.ts says by hand is kept, and completed with the rest. */
export function describeApi(app: Express, requireAuth: RequestHandler) {
  const error = { description: 'What went wrong, in words that can be shown, with a request ID', content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } } };
  const paths: Record<string, Record<string, unknown>> = Object.fromEntries(Object.entries(openapi.paths).map(([path, item]) => [path, { ...item }]));
  for (const { route } of (app.router as unknown as { stack: Layer[] }).stack) {
    if (!route || typeof route.path !== 'string') continue;
    const path = route.path.replace(/:(\w+)/g, '{$1}'), names = [...route.path.matchAll(/:(\w+)/g)].map(match => match[1]);
    for (const method of new Set(route.stack.map(step => step.method))) {
      if (!method) continue;
      const dto = route.stack.find(step => step.handle.dto)?.handle.dto, signedIn = route.stack.some(step => step.handle === requireAuth);
      paths[path] = { ...paths[path], [method]: {
        tags: [path.replace(/^\/api\/v1\//, '/').split('/')[1]],
        ...signedIn ? { security: [{ bearerAuth: [] }] } : {},
        ...names.length ? { parameters: names.map(name => ({ name, in: 'path', required: true, schema: { type: 'string' } })) } : {},
        ...dto ? { requestBody: { required: true, content: { 'application/json': { schema: bodySchema(dto) } } } } : {},
        responses: { '2XX': { description: 'Done' }, '4XX': error, '5XX': error },
        ...paths[path]?.[method] as object | undefined,
      } };
    }
  }
  return { ...openapi, paths };
}
