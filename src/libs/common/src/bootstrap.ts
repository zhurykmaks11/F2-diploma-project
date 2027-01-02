import { type INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { correlationIdMiddleware } from './correlation/correlation.js';
import { GlobalExceptionFilter } from './errors/global-exception.filter.js';
import { HttpMetricsInterceptor } from './observability/metrics.js';

export const API_PREFIX = 'api/v1';

/**
 * Спільна конфігурація HTTP-застосунку (Розділ 2.3.2, 2.4.4–2.4.5):
 * correlationId → helmet → ValidationPipe (whitelist, forbidNonWhitelisted) → problem+json.
 */
export function configureHttpApp(app: INestApplication): INestApplication {
  app.use(correlationIdMiddleware);
  app.use(helmet());
  const http = app.getHttpAdapter().getInstance() as { disable?: (name: string) => void };
  http.disable?.('x-powered-by');

  app.setGlobalPrefix(API_PREFIX, {
    exclude: [
      { path: 'metrics', method: RequestMethod.GET },
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/live', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
      { path: '.well-known/jwks.json', method: RequestMethod.GET },
    ],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: false,
    }),
  );
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new HttpMetricsInterceptor());
  app.enableShutdownHooks();
  return app;
}
