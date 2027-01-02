import argon2 from 'argon2';
import type { PasswordHasher } from '../../application/ports.js';

/**
 * Argon2id з мінімальною конфігурацією OWASP (Розділ 2.4.2, SRS-NFR-SEC-03):
 * memoryCost 19 456 KiB, timeCost 2, parallelism 1, сіль 16 байт, хеш 32 байти.
 */
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  saltLength: 16,
  hashLength: 32,
} as const;

export class Argon2PasswordHasher implements PasswordHasher {
  private dummyHash?: Promise<string>;

  hash(plain: string): Promise<string> {
    return argon2.hash(plain, ARGON2_OPTIONS);
  }

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }

  async verifyDummy(plain: string): Promise<void> {
    this.dummyHash ??= argon2.hash('dummy-password-for-timing', ARGON2_OPTIONS);
    await this.verify(await this.dummyHash, plain);
  }
}
