/**
 * Контракти доменних подій (Розділ 2.5.3, ADR-001).
 * Конверт однаковий для всіх подій; eventId збігається з outbox.id продюсера.
 */

export const Topics = {
  course: 'course.events',
  order: 'order.events',
  access: 'access.events',
} as const;
export type Topic = (typeof Topics)[keyof typeof Topics];

/** DLQ-топік для топіка подій (алгоритм А2). */
export const dlqTopic = (topic: Topic): `${Topic}.dlq` => `${topic}.dlq`;

export type AggregateType = 'Course' | 'Order' | 'AccessGrant';

/** Відповідність агрегата топіку: ключ партиції — aggregateId, що гарантує порядок подій агрегата. */
export const topicForAggregate: Record<AggregateType, Topic> = {
  Course: Topics.course,
  Order: Topics.order,
  AccessGrant: Topics.access,
};

export interface EventEnvelope<TType extends string = string, TPayload = unknown> {
  eventId: string;
  eventType: TType;
  aggregateType: AggregateType;
  aggregateId: string;
  occurredAt: string;
  correlationId?: string;
  payload: TPayload;
}

export interface CourseAssetPayload {
  assetId: string;
  objectKey: string;
  contentType: string;
}

export interface CourseUpsertedPayload {
  courseId: string;
  version: number;
  title: string;
  authorId: string;
  category: string;
  tags: string[];
  priceMinor: number;
  currency: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  publishedAt: string | null;
  assets: CourseAssetPayload[];
}

export interface OrderCreatedPayload {
  orderId: string;
  userId: string;
  courseId: string;
  amountMinor: number;
  currency: string;
  createdAt: string;
}

export interface PaymentConfirmedPayload {
  orderId: string;
  userId: string;
  courseId: string;
  amountMinor: number;
  currency: string;
  paidAt: string;
}

export interface AccessGrantedPayload {
  grantId: string;
  userId: string;
  courseId: string;
  orderId: string;
  grantedAt: string;
}

export interface DomainEventMap {
  CourseUpserted: CourseUpsertedPayload;
  OrderCreated: OrderCreatedPayload;
  PaymentConfirmed: PaymentConfirmedPayload;
  AccessGranted: AccessGrantedPayload;
}
export type DomainEventType = keyof DomainEventMap;
export type DomainEvent<T extends DomainEventType = DomainEventType> = EventEnvelope<T, DomainEventMap[T]>;

/** Повідомлення, готове до публікації в брокер. */
export interface OutgoingMessage {
  topic: string;
  key: string;
  value: string;
  headers?: Record<string, string>;
}

/** Порт публікації подій; реалізація — KafkaEventPublisher у @f2/kafka. */
export interface EventPublisher {
  publish(message: OutgoingMessage): Promise<void>;
}
