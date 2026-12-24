import { collect, ConfigurationError, connectionEnvironment, readEnvironment, sharedServices } from '@complyos/runtime/environment';

export function loadEnvironment(overrides: NodeJS.ProcessEnv = process.env) {
  const env = readEnvironment(new URL('../.env', import.meta.url), overrides), problems: string[] = [];
  const connections = collect(problems, () => connectionEnvironment(env));
  const shared = sharedServices(env, new URL('../../../', import.meta.url), problems);
  if (problems.length || !connections) throw new ConfigurationError([...new Set(problems)]);
  // Connections to other services are encrypted with the API's signing secret. Without it their checks stay off.
  return { ...connections, ...shared, integrationSecret: env.ACCESS_JWT_SECRET && env.ACCESS_JWT_SECRET.length >= 32 ? env.ACCESS_JWT_SECRET : null };
}
