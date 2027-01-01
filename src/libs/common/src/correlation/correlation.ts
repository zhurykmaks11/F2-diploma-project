import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

/** X-Correlation-Id наскрізно через HTTP, логи та заголовки подій (SRS-NFR-OBS-02). */
export const CORRELATION_HEADER = 'x-correlation-id';
const VALID_ID = /^[A-Za-z0-9-]{8,64}$/;

interface CorrelationContext {
  correlationId: string;
}

const storage = new AsyncLocalStorage<CorrelationContext>();

export function getCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}

/** Виконати fn у контексті correlationId (для Kafka-консюмерів і фонових задач). */
export function runWithCorrelationId<T>(correlationId: string | undefined, fn: () => T): T {
  return storage.run({ correlationId: normalizeCorrelationId(correlationId) }, fn);
}

export function normalizeCorrelationId(value: unknown): string {
  return typeof value === 'string' && VALID_ID.test(value) ? value : randomUUID();
}

/** Express-сумісний middleware: бере заголовок від Gateway або генерує новий UUID. */
export function correlationIdMiddleware(
  req: IncomingMessage & { correlationId?: string },
  res: ServerResponse,
  next: () => void,
): void {
  const correlationId = normalizeCorrelationId(req.headers[CORRELATION_HEADER]);
  req.correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);
  storage.run({ correlationId }, next);
}
