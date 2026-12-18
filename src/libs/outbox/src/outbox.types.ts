import type { AggregateType, DomainEventType } from '@f2/contracts';

/** Рядок таблиці outbox (Розділ 2.7.2, 2.7.3). */
export interface OutboxRecord {
  id: string;
  aggregateType: AggregateType;
  aggregateId: string;
  eventType: DomainEventType;
  payload: unknown;
  headers: Record<string, string>;
  createdAt: Date;
  publishedAt: Date | null;
  attempts: number;
  nextAttemptAt: Date;
}

/** Транзакційна частина сховища Outbox: усі виклики виконуються в одній транзакції. */
export interface OutboxTransaction {
  /** SELECT … WHERE published_at IS NULL AND next_attempt_at ≤ now ORDER BY created_at LIMIT n FOR UPDATE SKIP LOCKED */
  lockBatch(now: Date, limit: number): Promise<OutboxRecord[]>;
  markPublished(id: string, at: Date): Promise<void>;
  markFailed(id: string, attempts: number, nextAttemptAt: Date): Promise<void>;
}

export interface OutboxStore {
  transaction<T>(work: (tx: OutboxTransaction) => Promise<T>): Promise<T>;
}
