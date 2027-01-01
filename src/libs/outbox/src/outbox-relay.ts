import { type EventPublisher, topicForAggregate } from '@f2/contracts';
import type { OutboxRecord, OutboxStore } from './outbox.types.js';

export interface OutboxRelayOptions {
  /** N — розмір пакета (А1, крок 1). */
  batchSize: number;
  /** Після цієї кількості невдалих спроб — алерт OUTBOX_STUCK. */
  maxAttempts: number;
  /** Верхня межа затримки повтору, с. */
  maxBackoffSeconds: number;
}

export interface RelayResult {
  published: number;
  failed: number;
}

export type OutboxAlert = (code: 'OUTBOX_STUCK', record: OutboxRecord) => void;

const DEFAULTS: OutboxRelayOptions = { batchSize: 100, maxAttempts: 10, maxBackoffSeconds: 60 };

/**
 * Алгоритм А1 «Outbox Relay» (Розділ 2.3.3.1).
 * Публікує неопубліковані події в порядку створення; після першої невдачі цикл
 * переривається, щоб пізніші події агрегата не випередили ранішу.
 */
export class OutboxRelay {
  private readonly options: OutboxRelayOptions;

  constructor(
    private readonly store: OutboxStore,
    private readonly publisher: EventPublisher,
    options: Partial<OutboxRelayOptions> = {},
    private readonly alert: OutboxAlert = () => undefined,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.options = { ...DEFAULTS, ...options };
  }

  runOnce(): Promise<RelayResult> {
    const now = this.clock();
    return this.store.transaction(async (tx) => {
      const batch = await tx.lockBatch(now, this.options.batchSize);
      let published = 0;
      for (const record of batch) {
        const ok = await this.tryPublish(record);
        if (ok) {
          await tx.markPublished(record.id, now);
          published += 1;
          continue;
        }
        const attempts = record.attempts + 1;
        const delaySeconds = Math.min(2 ** attempts, this.options.maxBackoffSeconds);
        await tx.markFailed(record.id, attempts, new Date(now.getTime() + delaySeconds * 1000));
        if (attempts >= this.options.maxAttempts) this.alert('OUTBOX_STUCK', record);
        return { published, failed: 1 };
      }
      return { published, failed: 0 };
    });
  }

  private async tryPublish(record: OutboxRecord): Promise<boolean> {
    try {
      await this.publisher.publish({
        topic: topicForAggregate[record.aggregateType],
        key: record.aggregateId,
        value: JSON.stringify({
          eventId: record.id,
          eventType: record.eventType,
          aggregateType: record.aggregateType,
          aggregateId: record.aggregateId,
          occurredAt: record.createdAt.toISOString(),
          correlationId: record.headers.correlationId,
          payload: record.payload,
        }),
        headers: { ...record.headers, eventType: record.eventType },
      });
      return true;
    } catch {
      return false;
    }
  }
}
