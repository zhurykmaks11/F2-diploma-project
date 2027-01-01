import { randomUUID } from 'node:crypto';
import {
  type ConsumerTransaction,
  type DeadLetterPublisher,
  IdempotentConsumer,
  type ProcessedEventStore,
  type RawMessage,
} from './idempotent-consumer.js';

class InMemoryStore implements ProcessedEventStore {
  readonly processed = new Set<string>();
  failuresLeft = 0;
  async transaction<T>(work: (tx: ConsumerTransaction) => Promise<T>): Promise<T> {
    if (this.failuresLeft > 0) {
      this.failuresLeft -= 1;
      throw new Error('db unavailable');
    }
    const staged = new Set<string>();
    const result = await work({
      markProcessed: async (id) => {
        if (this.processed.has(id) || staged.has(id)) return false;
        staged.add(id);
        return true;
      },
    });
    staged.forEach((id) => this.processed.add(id)); // commit
    return result;
  }
}

class FakeDlq implements DeadLetterPublisher {
  readonly sent: Array<{ message: RawMessage; reason: string }> = [];
  available = true;
  async sendToDlq(message: RawMessage, reason: string): Promise<boolean> {
    if (!this.available) return false;
    this.sent.push({ message, reason });
    return true;
  }
}

const paymentConfirmed = (eventId = randomUUID()): RawMessage => ({
  topic: 'order.events',
  key: 'o1',
  value: JSON.stringify({
    eventId,
    eventType: 'PaymentConfirmed',
    aggregateType: 'Order',
    aggregateId: randomUUID(),
    occurredAt: '2027-02-01T10:00:00.000Z',
    payload: { orderId: 'o1' },
  }),
});

function setup() {
  const store = new InMemoryStore();
  const dlq = new FakeDlq();
  const handler = vi.fn(async () => undefined);
  const sleep = vi.fn(async (_ms: number) => undefined);
  const consumer = new IdempotentConsumer(store, handler, dlq, { handledTypes: ['PaymentConfirmed'], sleep });
  return { store, dlq, handler, sleep, consumer };
}

describe('IdempotentConsumer (алгоритм А2)', () => {
  it('обробляє подію рівно один раз при повторній доставці', async () => {
    const { consumer, handler } = setup();
    const message = paymentConfirmed();
    expect(await consumer.consume(message)).toEqual({ status: 'processed', commit: true });
    expect(await consumer.consume(message)).toEqual({ status: 'duplicate', commit: true });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('невалідне повідомлення одразу відправляє в DLQ', async () => {
    const { consumer, dlq, handler } = setup();
    const outcome = await consumer.consume({ topic: 'order.events', key: null, value: '{"broken":' });
    expect(outcome).toMatchObject({ status: 'dead-lettered', reason: 'INVALID_SCHEMA' });
    expect(dlq.sent).toHaveLength(1);
    expect(handler).not.toHaveBeenCalled();
  });

  it('пропускає типи подій, які консюмер не обробляє', async () => {
    const { consumer } = setup();
    const message = paymentConfirmed();
    const value = JSON.parse(message.value as string) as Record<string, unknown>;
    const outcome = await consumer.consume({
      ...message,
      value: JSON.stringify({ ...value, eventType: 'OrderCreated' }),
    });
    expect(outcome).toEqual({ status: 'skipped', commit: true });
  });

  it('повторює з затримками 1, 2, 4 с і успішно обробляє після відновлення БД', async () => {
    const { consumer, store, sleep } = setup();
    store.failuresLeft = 3;
    expect(await consumer.consume(paymentConfirmed())).toEqual({ status: 'processed', commit: true });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([1000, 2000, 4000]);
  });

  it('після 5 повторів відправляє в DLQ (затримки 1–16 с, разом 31 с)', async () => {
    const { consumer, store, sleep, dlq } = setup();
    store.failuresLeft = 100;
    const outcome = await consumer.consume(paymentConfirmed());
    expect(outcome).toMatchObject({ status: 'dead-lettered', commit: true, reason: 'db unavailable' });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(dlq.sent).toHaveLength(1);
  });

  it('якщо DLQ недоступна — offset не фіксується', async () => {
    const { consumer, dlq } = setup();
    dlq.available = false;
    const outcome = await consumer.consume({ topic: 'order.events', key: null, value: null });
    expect(outcome).toMatchObject({ status: 'retry-later', commit: false });
  });

  it('помилка обробника відкочує запис processed_events', async () => {
    const { consumer, store, handler } = setup();
    handler.mockRejectedValueOnce(new Error('handler failed'));
    const message = paymentConfirmed();
    expect(await consumer.consume(message)).toEqual({ status: 'processed', commit: true });
    expect(handler).toHaveBeenCalledTimes(2);
    expect(store.processed.size).toBe(1);
  });
});
