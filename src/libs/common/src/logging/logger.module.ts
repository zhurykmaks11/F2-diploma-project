import { type DynamicModule } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import type { IncomingMessage } from 'node:http';

/** Поля з персональними даними та секретами, які маскуються в логах (SRS-NFR-SEC-09, 2.4.7). */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.email',
  '*.refreshToken',
  '*.accessToken',
  '*.signature',
];

export function createLoggerModule(
  serviceName: string,
  level = process.env.LOG_LEVEL ?? 'info',
): DynamicModule {
  return LoggerModule.forRoot({
    pinoHttp: {
      name: serviceName,
      level,
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      genReqId: (req: IncomingMessage & { correlationId?: string }) => req.correlationId ?? 'unknown',
      customProps: (req: IncomingMessage & { correlationId?: string }) => ({
        correlationId: req.correlationId,
      }),
      autoLogging: { ignore: (req) => req.url === '/metrics' || req.url?.startsWith('/health') === true },
    },
  });
}
