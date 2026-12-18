import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { getCorrelationId } from '../correlation/correlation.js';
import { DomainError, domainErrorStatus } from './domain-error.js';
import { type FieldError, problem, PROBLEM_CONTENT_TYPE, type ProblemDetails } from './problem.js';

/**
 * Перетворює будь-яку помилку на RFC 9457 (Розділ 2.3.2, 2.4.5):
 * DomainError → код за видом помилки; HttpException → її код; інше → 500 без stack trace.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const body = this.toProblem(exception);
    body.instance = req.originalUrl ?? req.url;
    body.correlationId = getCorrelationId();

    if (body.status >= 500) {
      this.logger.error({ err: exception, correlationId: body.correlationId }, 'Unhandled error');
    }
    res.status(body.status).type(PROBLEM_CONTENT_TYPE).json(body);
  }

  toProblem(exception: unknown): ProblemDetails {
    if (exception instanceof DomainError) {
      return problem(domainErrorStatus[exception.kind], { code: exception.code, detail: exception.message });
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const errors = extractValidationErrors(response);
      const detail =
        typeof response === 'string'
          ? response
          : errors
            ? 'Request validation failed'
            : typeof (response as { message?: unknown }).message === 'string'
              ? (response as { message: string }).message
              : undefined;
      return problem(status, { detail, ...(errors ? { errors } : {}) });
    }
    return problem(500);
  }
}

/** ValidationPipe повертає message: string[]; перетворюємо на errors[] з назвою поля. */
function extractValidationErrors(response: unknown): FieldError[] | undefined {
  const message = (response as { message?: unknown })?.message;
  if (!Array.isArray(message)) return undefined;
  return message.map((m) => {
    const text = String(m);
    const extra = /^property (\S+) should not exist$/.exec(text);
    const field = extra?.[1] ?? text.split(' ')[0] ?? '';
    return { field, message: text };
  });
}
