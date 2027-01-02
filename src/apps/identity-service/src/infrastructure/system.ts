import { v7 as uuidv7 } from 'uuid';
import type { Clock, IdGenerator } from '../application/ports.js';

/** UUIDv7: упорядковані за часом ідентифікатори, дружні до B-tree індексу (Розділ 2.7.1). */
export class UuidV7Generator implements IdGenerator {
  next(): string {
    return uuidv7();
  }
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
