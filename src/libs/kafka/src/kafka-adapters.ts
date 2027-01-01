import { KafkaJS } from '@confluentinc/kafka-javascript';
import { dlqTopic, type EventPublisher, type OutgoingMessage, type Topic } from '@f2/contracts';
import type {
  DeadLetterPublisher,
  IdempotentConsumer,
  RawMessage,
  ConsumerTransaction,
} from './idempotent-consumer.js';

export interface KafkaConnectionOptions {
  clientId: string;
  brokers: string[];
}

export function createKafka(options: KafkaConnectionOptions): KafkaJS.Kafka {
  return new KafkaJS.Kafka({ kafkaJS: { clientId: options.clientId, brokers: options.brokers } });
}

/** Ідемпотентний продюсер: acks=all, enable.idempotence=true (ADR-001, ADR-002). */
export class KafkaEventPublisher implements EventPublisher, DeadLetterPublisher {
  private readonly producer: KafkaJS.Producer;
  private connected = false;

  constructor(kafka: KafkaJS.Kafka) {
    this.producer = kafka.producer({ kafkaJS: { idempotent: true, acks: -1 } });
  }

  async connect(): Promise<void> {
    if (!this.connected) {
      await this.producer.connect();
      this.connected = true;
    }
  }

  async disconnect(): Promise<void> {
    if (this.connected) await this.producer.disconnect();
    this.connected = false;
  }

  async publish(message: OutgoingMessage): Promise<void> {
    await this.connect();
    await this.producer.send({
      topic: message.topic,
      messages: [{ key: message.key, value: message.value, headers: message.headers }],
    });
  }

  async sendToDlq(message: RawMessage, reason: string): Promise<boolean> {
    try {
      await this.publish({
        topic: dlqTopic(message.topic as Topic),
        key: message.key ?? 'unknown',
        value: message.value === null ? '' : message.value.toString(),
        headers: {
          ...message.headers,
          'dlq-reason': reason.slice(0, 500),
          'dlq-source-topic': message.topic,
        },
      });
      return true;
    } catch {
      return false;
    }
  }
}

export interface ConsumerRunnerOptions {
  groupId: string;
  topics: string[];
}

/**
 * Запуск консюмера з ручним комітом offset (А2, кроки 8–10): offset фіксується лише
 * після успішної обробки або запису в DLQ.
 */
export class KafkaConsumerRunner<Tx extends ConsumerTransaction> {
  private readonly consumer: KafkaJS.Consumer;

  constructor(
    kafka: KafkaJS.Kafka,
    private readonly options: ConsumerRunnerOptions,
    private readonly processor: IdempotentConsumer<Tx>,
  ) {
    this.consumer = kafka.consumer({
      kafkaJS: { groupId: options.groupId, fromBeginning: true, autoCommit: false },
    });
  }

  async start(): Promise<void> {
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: this.options.topics });
    await this.consumer.run({
      eachMessage: async ({ topic, partition, message }) => {
        const outcome = await this.processor.consume({
          topic,
          key: message.key ? message.key.toString() : null,
          value: message.value,
          headers: toStringHeaders(message.headers),
        });
        if (outcome.commit) {
          await this.consumer.commitOffsets([
            { topic, partition, offset: (BigInt(message.offset) + 1n).toString() },
          ]);
        } else {
          throw new Error(`Message not committed: ${outcome.reason}`);
        }
      },
    });
  }

  async stop(): Promise<void> {
    await this.consumer.disconnect();
  }
}

function toStringHeaders(headers: KafkaJS.IHeaders | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (value === undefined) continue;
    const first = Array.isArray(value) ? value[0] : value;
    if (first !== undefined) result[key] = first.toString();
  }
  return result;
}
