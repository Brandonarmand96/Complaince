import { readFileSync } from 'node:fs';
import { describe, expect, it, jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../dist/app.js';
import { accessRule } from '../dist/access.js';
import { ROLE_PERMISSION_MATRIX } from '@complyos/runtime/roles';
import { hasAny } from '@complyos/runtime/authorization';
import { issueAccessToken } from '@complyos/runtime/auth';

const routes = ['app', 'workspace-routes'].flatMap(name => [...readFileSync(new URL(`../src/${name}.ts`, import.meta.url), 'utf8').matchAll(/app\.(get|post|put|patch|delete)\('\/api\/v1(\/[^']*)'/g)].map(match => [match[1].toUpperCase(), match[2].replace(/:\w+/g, 'x')]));
const allowed = (role, method, path) => { const rule = accessRule(method, path); return Array.isArray(rule) && hasAny({ permissions: [...ROLE_PERMISSION_MATRIX[role]] }, ...rule); };

describe('access rules', () => {
  it('covers every API route', () => {
    expect(routes.length).toBeGreaterThan(180);
    expect(routes.filter(([method, path]) => accessRule(method, path) === null)).toEqual([]);
  });
  it('refuses a route nobody listed', () => expect(accessRule('GET', '/something-new')).toBeNull());
  it('keeps vendors, auditors and employees out of the registers', () => {
    for (const path of ['/risks', '/findings', '/audits', '/vendors', '/controls', '/search', '/exports/risks/csv', '/reports']) for (const role of ['Vendor User', 'External Auditor', 'Employee']) expect([role, path, allowed(role, 'GET', path)]).toEqual([role, path, false]);
    expect(allowed('Vendor User', 'GET', '/evidence')).toBe(false);
    expect(allowed('Vendor User', 'GET', '/vendor-portal/assessments')).toBe(true);
    expect(allowed('External Auditor', 'GET', '/external-auditor/workspace')).toBe(true);
    expect(allowed('Employee', 'GET', '/my-work')).toBe(true);
  });
  it('lets each working role reach its own area', () => {
    for (const [role, path] of [['Risk Manager', '/risks'], ['Internal Auditor', '/audits'], ['Compliance Manager', '/programs'], ['Control Owner', '/control-mappings'], ['Policy Approver', '/policy-versions/x/approve']]) expect([role, allowed(role, 'POST', path)]).toEqual([role, true]);
    expect(allowed('Compliance Manager', 'POST', '/integrations')).toBe(false);
    expect(allowed('Organization Owner', 'POST', '/integrations')).toBe(true);
  });
  it('is applied before the handler, and browsers may send PUT', async () => {
    const authConfig = { accessSecret: 'test-secret-that-is-at-least-32-characters-long', issuer: 'i', audience: 'a', accessTtlSeconds: 900, refreshTtlSeconds: 3600 };
    const list = jest.fn().mockResolvedValue({ data: [] });
    const app = createApp({ webOrigin: 'http://127.0.0.1:5173', nodeEnv: 'test', authConfig, auth: { validateAccess: async () => undefined }, security: {}, risks: { list }, access: async () => ({ permissions: ['workspace:read'] }) });
    const token = await issueAccessToken(authConfig, 'u', 's');
    expect((await request(app).get('/api/v1/risks').set('Authorization', `Bearer ${token}`)).status).toBe(403);
    expect(list).not.toHaveBeenCalled();
    expect((await request(app).get('/api/v1/risks')).status).toBe(401);
    expect((await request(app).options('/api/v1/risk-scale').set('Origin', 'http://127.0.0.1:5173')).headers['access-control-allow-methods']).toContain('PUT');
  });
  it('refuses to start in production without access rules', () => expect(() => createApp({ nodeEnv: 'production' })).toThrow('Access rules'));
});
