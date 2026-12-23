import { pino } from 'pino';
export function createLogger(level = 'info') {
  return pino({ level, redact: { paths: ['password','*.password','token','*.token','*Token','*.credential','*.secret','*.privateKey','restrictedContent','databaseUrl', 'redisUrl', 'authorization', 'req.headers.authorization', 'req.headers.cookie'], censor: '[REDACTED]' } });
}
