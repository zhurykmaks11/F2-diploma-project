import type { EventPublisher, OutgoingMessage } from '@f2/contracts';
import { OutboxRelay } from './outbox-relay.js';
import type { OutboxRecord, OutboxStore, OutboxTransaction } from './outbox.types.js';

const NOW = new Date('2027-01-10T10:00:00.000Z');

function record(id: string, aggregateId = 'a1', attempts = 0): OutboxRecord {
  return {
    id,
    aggregateType: 'Order',
    aggregateId,
    eventType: 'OrderCreated',
    payload: { orderId: aggregateId },
    headers: { correlationId: 'corr-12345678' },
    createdAt: new Date(NOW.getTime() - 1000),
    publishedAt: null,
    attempts,
    nextAttemptAt: NOW,
  };
}

class InMemoryOutbox implements OutboxStore {
  readonly published = new Map<string, Date>();
  readonly failed = new Map<string, { attempts: number; nextAttemptAt: Date }>();
  constructor(private readonly rows: OutboxRecord[]) {}
  lastLimit = 0;

  transaction<T>(work: (tx: OutboxTransaction) => Promise<T>): Promise<T> {
    const tx: OutboxTransaction = {
      lockBatch: async (_now, limit) => {
        this.lastLimit = limit;
        return this.rows.slice(0, limit);
      },
      markPublished: async (id, at) => void this.published.set(id, at),
      markFailed: async (id, attempts, nextAttemptAt) =>
        void this.failed.set(id, { attempts, nextAttemptAt }),
    };
    return work(tx);
  }
}

class FakePublisher implements EventPublisher {
  readonly sent: OutgoingMessage[] = [];
  constructor(private readonly failOn = new Set<string>()) {}
  async publish(message: OutgoingMessage): Promise<void> {
    const { eventId } = JSON.parse(message.value) as { eventId: string };
    if (this.failOn.has(eventId)) throw new Error('broker unavailable');
    this.sent.push(message);
  }
}

describe('OutboxRelay (алгоритм А1)', () => {
  it('публікує пакет у порядку створення з ключем партиції aggregateId', async () => {
    const store = new InMemoryOutbox([record('e1', 'o1'), record('e2', 'o2')]);
    const publisher = new FakePublisher();
    const result = await new OutboxRelay(store, publisher, {}, undefined, () => NOW).runOnce();

    expect(result).toEqual({ published: 2, failed: 0 });
    expect(publisher.sent.map((m) => [m.topic, m.key])).toEqual([
      ['order.events', 'o1'],
      ['order.events', 'o2'],
    ]);
    expect(JSON.parse(publisher.sent[0]!.value)).toMatchObject({
      eventId: 'e1',
      eventType: 'OrderCreated',
      correlationId: 'corr-12345678',
    });
    expect([...store.published.keys()]).toEqual(['e1', 'e2']);
  });

  it('порожня вибірка — без звернень до брокера', async () => {
    const publisher = new FakePublisher();
    const result = await new OutboxRelay(new InMemoryOutbox([]), publisher).runOnce();
    expect(result).toEqual({ published: 0, failed: 0 });
    expect(publisher.sent).toHaveLength(0);
  });

  it('після першої невдачі перериває цикл, щоб не порушити порядок подій', async () => {
    const store = new InMemoryOutbox([record('e1'), record('e2'), record('e3')]);
    const publisher = new FakePublisher(new Set(['e2']));
    const result = await new OutboxRelay(store, publisher, {}, undefined, () => NOW).runOnce();

    expect(result).toEqual({ published: 1, failed: 1 });
    expect(store.published.has('e3')).toBe(false);
    expect(store.failed.get('e2')).toEqual({ attempts: 1, nextAttemptAt: new Date(NOW.getTime() + 2000) });
  });

  it('експоненційна затримка обмежена 60 с, після 10 спроб — алерт OUTBOX_STUCK', async () => {
    const store = new InMemoryOutbox([record('e1', 'a1', 9)]);
    const alert = vi.fn();
    await new OutboxRelay(store, new FakePublisher(new Set(['e1'])), {}, alert, () => NOW).runOnce();

    expect(store.failed.get('e1')).toEqual({ attempts: 10, nextAttemptAt: new Date(NOW.getTime() + 60_000) });
    expect(alert).toHaveBeenCalledWith('OUTBOX_STUCK', expect.objectContaining({ id: 'e1' }));
  });

  it('використовує розмір пакета N', async () => {
    const store = new InMemoryOutbox([]);
    await new OutboxRelay(store, new FakePublisher(), { batchSize: 25 }).runOnce();
    expect(store.lastLimit).toBe(25);
  });
});
