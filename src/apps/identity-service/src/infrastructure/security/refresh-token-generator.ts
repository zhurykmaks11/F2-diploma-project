import { createHash, randomBytes } from 'node:crypto';
import type { RefreshTokenGenerator } from '../../application/ports.js';

/** Refresh token — 256 випадкових біт (base64url); у БД — лише SHA-256 (hex, 64 символи). */
export class CryptoRefreshTokenGenerator implements RefreshTokenGenerator {
  generate(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: this.hash(token) };
  }

  hash(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }
}
