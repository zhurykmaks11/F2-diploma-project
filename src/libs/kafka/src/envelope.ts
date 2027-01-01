import { z } from 'zod';
import type { EventEnvelope } from '@f2/contracts';

const envelopeSchema = z.object({
  eventId: z.uuid(),
  eventType: z.string().min(1).max(100),
  aggregateType: z.enum(['Course', 'Order', 'AccessGrant']),
  aggregateId: z.uuid(),
  occurredAt: z.iso.datetime({ offset: true }),
  correlationId: z.string().max(64).optional(),
  payload: z.unknown(),
});

/** Розбір і перевірка конверта події; null — невалідне («отруйне») повідомлення (А2, крок 2). */
export function parseEnvelope(value: Buffer | string | null | undefined): EventEnvelope | null {
  if (value === null || value === undefined) return null;
  try {
    const json: unknown = JSON.parse(typeof value === 'string' ? value : value.toString('utf8'));
    const result = envelopeSchema.safeParse(json);
    return result.success ? (result.data as EventEnvelope) : null;
  } catch {
    return null;
  }
}
