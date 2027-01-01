import type { EventEnvelope } from '@f2/contracts';
import { parseEnvelope } from './envelope.js';

/** Транзакція сховища консюмера: processed_events і бізнес-зміни комітяться разом. */
export interface ConsumerTransaction {
  /** INSERT INTO processed_events(event_id, event_type) … ON CONFLICT DO NOTHING; true — вставлено. */
  markProcessed(eventId: string, eventType: string): Promise<boolean>;
}

export interface ProcessedEventStore<Tx extends ConsumerTransaction = ConsumerTransaction> {
  transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
}

export interface RawMessage {
  topic: string;
  key: string | null;
  value: Buffer | string | null;
  headers?: Record<string, string>;
}

export interface DeadLetterPublisher {
  /** Повертає false, якщо DLQ недоступна. */
  sendToDlq(message: RawMessage, reason: string): Promise<boolean>;
}

export type EventHandler<Tx extends ConsumerTransaction> = (tx: Tx, event: EventEnvelope) => Promise<void>;

export interface IdempotentConsumerOptions {
  /** Типи подій, які обробляє консюмер; інші пропускаються з фіксацією offset (А2, крок 3). */
  handledTypes: readonly string[];
  maxRetries: number;
  sleep: (ms: number) => Promise<void>;
}

/** commit — зафіксувати offset; retry-later — НЕ фіксувати (повторна доставка після перезапуску). */
export type ConsumeOutcome =
  | { status: 'processed'; commit: true }
  | { status: 'duplicate'; commit: true }
  | { status: 'skipped'; commit: true }
  | { status: 'dead-lettered'; commit: true; reason: string }
  | { status: 'retry-later'; commit: false; reason: string };

/**
 * Алгоритм А2 «Idempotent Consumer з Retry та DLQ» (Розділ 2.3.3.2, SRS-FUN-20…22, SRS-NFR-REL-02).
 * Повтори з експоненційною затримкою 1, 2, 4, 8, 16 с; далі — DLQ.
 */
export class IdempotentConsumer<Tx extends ConsumerTransaction> {
  private readonly options: IdempotentConsumerOptions;

  constructor(
    private readonly store: ProcessedEventStore<Tx>,
    private readonly handler: EventHandler<Tx>,
    private readonly dlq: DeadLetterPublisher,
    options: Partial<IdempotentConsumerOptions> & Pick<IdempotentConsumerOptions, 'handledTypes'>,
  ) {
    this.options = {
      maxRetries: 5,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      ...options,
    };
  }

  async consume(message: RawMessage): Promise<ConsumeOutcome> {
    const event = parseEnvelope(message.value);
    if (!event) return this.deadLetter(message, 'INVALID_SCHEMA');
    if (!this.options.handledTypes.includes(event.eventType)) return { status: 'skipped', commit: true };

    let failures = 0;
    for (;;) {
      try {
        const inserted = await this.store.transaction(async (tx) => {
          const fresh = await tx.markProcessed(event.eventId, event.eventType);
          if (!fresh) return false;
          await this.handler(tx, event);
          return true;
        });
        return inserted ? { status: 'processed', commit: true } : { status: 'duplicate', commit: true };
      } catch (err) {
        failures += 1;
        if (failures > this.options.maxRetries) {
          return this.deadLetter(message, err instanceof Error ? err.message : String(err));
        }
        await this.options.sleep(2 ** (failures - 1) * 1000);
      }
    }
  }

  private async deadLetter(message: RawMessage, reason: string): Promise<ConsumeOutcome> {
    const sent = await this.dlq.sendToDlq(message, reason).catch(() => false);
    return sent
      ? { status: 'dead-lettered', commit: true, reason }
      : { status: 'retry-later', commit: false, reason };
  }
}
