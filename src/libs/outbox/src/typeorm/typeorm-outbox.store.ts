import { v7 as uuidv7 } from 'uuid';
import type { DataSource, EntityManager } from 'typeorm';
import type { AggregateType, DomainEventMap, DomainEventType } from '@f2/contracts';
import type { OutboxRecord, OutboxStore, OutboxTransaction } from '../outbox.types.js';
import { OutboxEntity } from './outbox.schema.js';

/** Реалізація OutboxStore на TypeORM/PostgreSQL (FOR UPDATE SKIP LOCKED — безпечно для кількох реплік). */
export class TypeOrmOutboxStore implements OutboxStore {
  constructor(private readonly dataSource: DataSource) {}

  transaction<T>(work: (tx: OutboxTransaction) => Promise<T>): Promise<T> {
    return this.dataSource.transaction('READ COMMITTED', (manager) =>
      work(new TypeOrmOutboxTransaction(manager)),
    );
  }
}

class TypeOrmOutboxTransaction implements OutboxTransaction {
  constructor(private readonly manager: EntityManager) {}

  lockBatch(now: Date, limit: number): Promise<OutboxRecord[]> {
    return this.manager
      .getRepository(OutboxEntity)
      .createQueryBuilder('o')
      .where('o.published_at IS NULL')
      .andWhere('o.next_attempt_at <= :now', { now })
      .orderBy('o.created_at', 'ASC')
      .limit(limit)
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .getMany();
  }

  async markPublished(id: string, at: Date): Promise<void> {
    await this.manager.getRepository(OutboxEntity).update({ id }, { publishedAt: at });
  }

  async markFailed(id: string, attempts: number, nextAttemptAt: Date): Promise<void> {
    await this.manager.getRepository(OutboxEntity).update({ id }, { attempts, nextAttemptAt });
  }
}

export interface NewOutboxEvent<T extends DomainEventType> {
  aggregateType: AggregateType;
  aggregateId: string;
  eventType: T;
  payload: DomainEventMap[T];
  correlationId?: string;
}

/**
 * Додає подію в Outbox у межах транзакції бізнес-операції (Unit of Work, SRS-FUN-15).
 * Повертає eventId, що збігається з outbox.id.
 */
export async function appendToOutbox<T extends DomainEventType>(
  manager: EntityManager,
  event: NewOutboxEvent<T>,
): Promise<string> {
  const id = uuidv7();
  await manager.getRepository(OutboxEntity).insert({
    id,
    aggregateType: event.aggregateType,
    aggregateId: event.aggregateId,
    eventType: event.eventType,
    payload: event.payload,
    headers: event.correlationId ? { correlationId: event.correlationId } : {},
  });
  return id;
}
