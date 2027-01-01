import { EntitySchema } from 'typeorm';
import type { OutboxRecord } from '../outbox.types.js';

/** TypeORM-схема таблиці outbox без декораторів (однакова для course_db і order_db). */
export const OutboxEntity = new EntitySchema<OutboxRecord>({
  name: 'OutboxRecord',
  tableName: 'outbox',
  columns: {
    id: { type: 'uuid', primary: true },
    aggregateType: { name: 'aggregate_type', type: 'varchar', length: 50 },
    aggregateId: { name: 'aggregate_id', type: 'uuid' },
    eventType: { name: 'event_type', type: 'varchar', length: 100 },
    payload: { type: 'jsonb' },
    headers: { type: 'jsonb', default: () => "'{}'::jsonb" },
    createdAt: { name: 'created_at', type: 'timestamptz', default: () => 'now()' },
    publishedAt: { name: 'published_at', type: 'timestamptz', nullable: true },
    attempts: { type: 'smallint', default: 0 },
    nextAttemptAt: { name: 'next_attempt_at', type: 'timestamptz', default: () => 'now()' },
  },
});

/** SQL міграції таблиці outbox і часткового індексу (Розділ 2.7.6). */
export const OUTBOX_DDL = `
CREATE TABLE IF NOT EXISTS outbox (
  id              uuid PRIMARY KEY,
  aggregate_type  varchar(50)  NOT NULL,
  aggregate_id    uuid         NOT NULL,
  event_type      varchar(100) NOT NULL,
  payload         jsonb        NOT NULL,
  headers         jsonb        NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  published_at    timestamptz  NULL,
  attempts        smallint     NOT NULL DEFAULT 0,
  next_attempt_at timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_outbox_pending ON outbox (next_attempt_at) WHERE published_at IS NULL;
`;
