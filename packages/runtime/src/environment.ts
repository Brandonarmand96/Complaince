import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export class ConfigurationError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Configuration error: ${problems.join('; ')}`);
    this.name = 'ConfigurationError';
  }
}
export function readEnvironment(file: URL, overrides: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  try { return { ...parseEnv(readFileSync(file, 'utf8')), ...overrides }; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return overrides;
    throw new ConfigurationError(['unable to read workspace .env']);
  }
}
export function connectionEnvironment(env: NodeJS.ProcessEnv) {
  const problems: string[] = [];
  const databaseUrl = env.DATABASE_URL?.trim() ?? '';
  const redisUrl = env.REDIS_URL?.trim() ?? '';
  for (const [field, value, protocols] of [
    ['DATABASE_URL', databaseUrl, ['postgres:', 'postgresql:']],
    ['REDIS_URL', redisUrl, ['redis:', 'rediss:']],
  ] as const) {
    if (!value) { problems.push(`${field} is required`); continue; }
    try {
      const parsed = new URL(value);
      if (!(protocols as readonly string[]).includes(parsed.protocol) || !parsed.hostname || parsed.hash ||
        (field === 'DATABASE_URL' ? parsed.pathname.length <= 1 : !/^\/(\d+)?$|^$/.test(parsed.pathname))) {
        problems.push(`${field} has an invalid protocol, host or database`);
      }
    } catch { problems.push(`${field} must be a valid connection URL`); }
  }
  const queuePrefix = env.QUEUE_PREFIX ?? 'complyos';
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(queuePrefix)) problems.push('QUEUE_PREFIX must contain 1–64 letters, digits, underscores or hyphens');
  const nodeEnv = env.NODE_ENV ?? 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) problems.push('NODE_ENV must be development, test or production');
  if (problems.length) throw new ConfigurationError(problems);
  return { databaseUrl, redisUrl, queuePrefix, nodeEnv: nodeEnv as 'development' | 'test' | 'production' };
}

const LOCAL_SECRET_HINT = 'must contain at least 32 characters. Make one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))"';
const number = (env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number, problems: string[]) => {
  const value = Number(env[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) problems.push(`${name} must be a whole number from ${min} to ${max}`);
  return value;
};
/** Collects the problems of several readers, so one start-up shows all of them at once. */
export function collect<T>(problems: string[], read: () => T): T | undefined {
  try { return read(); }
  catch (error) { if (!(error instanceof ConfigurationError)) throw error; problems.push(...error.problems); return undefined; }
}
/** Settings the API and the worker must agree on. `root` is the repository, so both use the same upload folder. */
export function sharedServices(env: NodeJS.ProcessEnv, root: URL, problems: string[]) {
  const accessSecret = env.ACCESS_JWT_SECRET ?? '', encryptionSecret = env.FILE_ENCRYPTION_SECRET || accessSecret;
  if (encryptionSecret.length < 32) problems.push(`FILE_ENCRYPTION_SECRET ${LOCAL_SECRET_HINT}`);
  const webOrigin = env.WEB_ORIGIN ?? 'http://127.0.0.1:5173';
  try { const url = new URL(webOrigin); if (!['http:', 'https:'].includes(url.protocol) || url.origin !== webOrigin) throw new Error(); }
  catch { problems.push('WEB_ORIGIN must be an HTTP(S) origin without a path'); }
  const secure = env.SMTP_SECURE ?? 'false';
  if (!['true', 'false', 'starttls'].includes(secure)) problems.push('SMTP_SECURE must be true, false or starttls');
  if (Boolean(env.SMTP_USER) !== Boolean(env.SMTP_PASSWORD)) problems.push('SMTP_USER and SMTP_PASSWORD must be set together');
  return {
    webOrigin,
    smtp: { host: env.SMTP_HOST || '127.0.0.1', port: number(env, 'SMTP_PORT', 1025, 1, 65535, problems), from: env.SMTP_FROM || 'ComplyOS <no-reply@complyos.local>', secure: secure === 'true', requireTls: secure === 'starttls', user: env.SMTP_USER || undefined, password: env.SMTP_PASSWORD || undefined },
    files: { root: resolve(fileURLToPath(root), env.FILE_STORAGE_ROOT || '.data/uploads'), encryptionSecret, grantSecret: env.FILE_GRANT_SECRET || encryptionSecret, maxBytes: number(env, 'FILE_MAX_BYTES', 10485760, 1, 52428800, problems), clamHost: env.CLAMAV_HOST || '127.0.0.1', clamPort: number(env, 'CLAMAV_PORT', 3310, 1, 65535, problems) },
  };
}
export { LOCAL_SECRET_HINT };
