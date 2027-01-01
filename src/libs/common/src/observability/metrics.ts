import {
  type CallHandler,
  Controller,
  Get,
  Header,
  Injectable,
  type NestInterceptor,
  type ExecutionContext,
} from '@nestjs/common';
import { collectDefaultMetrics, Histogram, Registry } from '@prometheus-io/client';
import { type Observable, tap } from 'rxjs';
import { Public } from '../auth/decorators.js';

/** Реєстр метрик сервісу; Prometheus збирає /metrics кожні 15 с (SRS-NFR-OBS-01). */
export const metricsRegistry = new Registry();
collectDefaultMetrics({ register: metricsRegistry });

export const httpRequestDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status'] as const,
  buckets: [0.01, 0.025, 0.05, 0.1, 0.12, 0.25, 0.5, 1, 2, 5],
  registers: [metricsRegistry],
});

@Injectable()
export class HttpMetricsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<{ method: string; route?: { path?: string } }>();
    const res = context.switchToHttp().getResponse<{ statusCode: number }>();
    const end = httpRequestDuration.startTimer({ method: req.method, route: req.route?.path ?? 'unknown' });
    return next.handle().pipe(
      tap({
        next: () => end({ status: String(res.statusCode) }),
        error: (err: { status?: number }) => end({ status: String(err?.status ?? 500) }),
      }),
    );
  }
}

@Controller()
export class MetricsController {
  @Public()
  @Get('metrics')
  @Header('Content-Type', metricsRegistry.contentType)
  metrics(): Promise<string> {
    return metricsRegistry.metrics();
  }
}
