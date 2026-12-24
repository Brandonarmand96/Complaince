import { collect, ConfigurationError, connectionEnvironment, LOCAL_SECRET_HINT, readEnvironment, sharedServices } from '@complyos/runtime/environment';
export { ConfigurationError } from '@complyos/runtime/environment';

const REPOSITORY = new URL('../../../../', import.meta.url);

export function validateEnvironment(env: NodeJS.ProcessEnv) {
  const problems: string[] = [];
  const connections = collect(problems, () => connectionEnvironment(env));
  const shared = sharedServices(env, REPOSITORY, problems);
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const text = env[name] ?? String(fallback), value = Number(text);
    if (!/^\d+$/.test(text) || value < min || value > max) problems.push(`${name} must be an integer ${min === 1 ? 'between' : 'from'} ${min} ${min === 1 ? 'and' : 'to'} ${max}`);
    return value;
  };
  const port = integer('PORT', 4000, 1, 65535);
  const accessSecret = env.ACCESS_JWT_SECRET ?? '';
  if (accessSecret.length < 32) problems.push(`ACCESS_JWT_SECRET ${LOCAL_SECRET_HINT}`);
  const accessTtlSeconds = integer('ACCESS_JWT_TTL_SECONDS', 900, 60, 3600);
  const refreshTtlSeconds = integer('REFRESH_TOKEN_TTL_SECONDS', 2592000, 3600, 7776000);
  const inactivityTimeoutSeconds = integer('SESSION_INACTIVITY_SECONDS', 1800, 300, 86400);
  const breachCheck = env.PASSWORD_BREACH_CHECK ?? 'off';
  if (!['off', 'hibp'].includes(breachCheck)) problems.push('PASSWORD_BREACH_CHECK must be off or hibp');
  if (connections?.nodeEnv === 'production') {
    if (accessSecret.startsWith('replace-with')) problems.push('ACCESS_JWT_SECRET still has the example value');
    if (!shared.webOrigin.startsWith('https://')) problems.push('WEB_ORIGIN must use https in production');
  }
  if (problems.length || !connections) throw new ConfigurationError([...new Set(problems)]);
  return Object.freeze({
    ...connections, ...shared, port, host: env.API_HOST || '127.0.0.1',
    publicHosts: (env.API_PUBLIC_HOSTS ?? '').split(',').map(host => host.trim().toLowerCase()).filter(Boolean),
    trustProxy: env.TRUST_PROXY === 'true', passwordBreachCheck: breachCheck === 'hibp',
    auth: Object.freeze({ accessSecret, issuer: env.ACCESS_JWT_ISSUER ?? 'complyos-api', audience: env.ACCESS_JWT_AUDIENCE ?? 'complyos-web', accessTtlSeconds, refreshTtlSeconds, inactivityTimeoutSeconds, lockoutAttempts: 5, lockoutSeconds: 900 }),
  });
}
export type ApiEnvironment = ReturnType<typeof validateEnvironment>;
export function loadEnvironment(overrides: NodeJS.ProcessEnv = process.env, file = new URL('../../.env', import.meta.url)) {
  return validateEnvironment(readEnvironment(file, overrides));
}
