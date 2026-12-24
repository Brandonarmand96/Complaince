import type { CheckKey, CheckObservation } from './automated-checks.js';
import { ProviderError, withProviderRetry, type Provider, type ProviderConnection } from './integrations-identity.js';

type Json = Record<string, unknown>;
export type GithubFetch = (url: string, headers: Record<string, string>) => Promise<{ status: number; body: unknown; headers: { get(name: string): string | null } }>;
const overHttp: GithubFetch = async (url, headers) => {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(20_000), redirect: 'error' });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) as unknown : null, headers: response.headers };
};
const REPOSITORY_LIMIT = 200;
export const GITHUB_CHECKS: Array<{ key: CheckKey; name: string }> = [
  { key: 'GITHUB_BRANCH_PROTECTION_ENABLED', name: 'Main branches are protected on GitHub' },
  { key: 'ADMIN_MFA_ENABLED', name: 'GitHub owners use two-step sign-in' },
  { key: 'CRITICAL_VULNERABILITIES_RESOLVED', name: 'No critical dependency alerts are open' },
];

/** Reads an organization on GitHub. It never writes. */
export function githubClient(organization: string, token: string, send: GithubFetch = overHttp) {
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(organization)) throw new ProviderError('This is not a valid GitHub organization name.', 422);
  const request = (path: string) => withProviderRetry(async () => {
    const response = await send(`https://api.github.com${path}`, { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28', 'user-agent': 'compliance-integration' });
    if (response.status === 429 || response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0') throw new ProviderError('GitHub asked us to slow down. Try again later.', 429, Math.min(5000, Number(response.headers.get('retry-after') ?? 1) * 1000));
    if (response.status >= 500) throw new ProviderError('GitHub is not responding.', 502);
    return response;
  });
  const explain = (status: number, what: string) => status === 401 ? 'GitHub did not accept the token.' : status === 403 ? `The token is not allowed to read ${what}.` : `GitHub could not find ${what}.`;
  const required = async (path: string, what: string) => {
    const response = await request(path);
    if (response.status >= 400) throw new ProviderError(explain(response.status, what), response.status === 401 ? 422 : response.status === 403 ? 422 : 404);
    return response;
  };
  const all = async (path: string, what: string, limit = 1000) => {
    const rows: Json[] = [];
    for (let page = 1; rows.length < limit; page++) {
      const body = (await required(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`, what)).body;
      if (!Array.isArray(body)) throw new ProviderError('GitHub sent an answer we could not read.', 502);
      rows.push(...body as Json[]);
      if (body.length < 100) break;
    }
    return rows;
  };
  const base = `/orgs/${organization}`;
  return {
    async test() { const body = (await required(base, 'this organization')).body as Json; return { name: String(body.name ?? body.login ?? organization) }; },
    /** What each check looks at. A part that cannot be read is reported as an error for that check only. */
    async observe(key: CheckKey): Promise<CheckObservation[]> {
      const observedAt = new Date().toISOString();
      const seen = (value: unknown, sourceReference: string): CheckObservation => ({ state: 'OBSERVED', observedAt, value, sourceReference });
      try {
        if (key === 'GITHUB_BRANCH_PROTECTION_ENABLED') {
          const repositories = (await all(`${base}/repos?type=all`, 'the list of repositories', REPOSITORY_LIMIT)).filter(repository => !repository.archived && !repository.disabled && Number(repository.size) !== 0);
          const observations: CheckObservation[] = [];
          for (const repository of repositories) {
            const name = String(repository.name), branch = String(repository.default_branch);
            const response = await request(`/repos/${organization}/${encodeURIComponent(name)}/branches/${encodeURIComponent(branch)}`);
            if (response.status >= 400) throw new ProviderError(explain(response.status, `the main branch of ${name}`), 422);
            observations.push(seen((response.body as Json).protected === true, `${String(repository.html_url)} (${branch})`));
          }
          return observations;
        }
        if (key === 'ADMIN_MFA_ENABLED') {
          const owners = await all(`${base}/members?role=admin`, 'the list of owners');
          const missing = new Set((await all(`${base}/members?filter=2fa_disabled`, 'who has two-step sign-in. The token must belong to an owner')).map(member => String(member.login)));
          return owners.map(owner => seen({ isAdmin: true, mfaEnrolled: !missing.has(String(owner.login)), login: owner.login }, String(owner.html_url)));
        }
        if (key === 'CRITICAL_VULNERABILITIES_RESOLVED') {
          const body = (await required(`${base}/dependabot/alerts?state=open&severity=critical&per_page=100`, 'dependency alerts')).body as Json[];
          return [seen({ openCritical: body.length }, `https://github.com/orgs/${organization}/security/alerts/dependabot`)];
        }
        return [];
      } catch (error) {
        if (error instanceof ProviderError || error instanceof TypeError || error instanceof DOMException) return [{ state: 'ERROR', observedAt, error: error instanceof ProviderError ? error.message : 'GitHub could not be reached.' }];
        throw error;
      }
    },
  };
}

export function connectProvider(provider: Provider, configuration: Record<string, unknown>, secret: string): ProviderConnection {
  if (provider !== 'GITHUB') throw new ProviderError('Only GitHub can be connected at the moment.', 422);
  return githubClient(String(configuration.organization ?? ''), secret);
}
