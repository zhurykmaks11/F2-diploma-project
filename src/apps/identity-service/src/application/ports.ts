import type { Role } from '@f2/common';
import type { RefreshToken } from '../domain/refresh-token.js';
import type { User } from '../domain/user.js';

/** Порти (Outbound) застосунку. Реалізації — у infrastructure/, у тестах — in-memory. */

export interface UserRepository {
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  /** Кидає EmailAlreadyRegisteredError, якщо e-mail зайнятий (UNIQUE lower(email)). */
  insert(user: User): Promise<void>;
  /**
   * Оптимістичне блокування: зберігає стан, лише якщо версія в БД дорівнює user.version.
   * Повертає false, якщо запис паралельно змінив інший запит.
   */
  updateIfVersionMatches(user: User): Promise<boolean>;
}

export interface RefreshTokenRepository {
  findByHash(tokenHash: string): Promise<RefreshToken | null>;
  insert(token: RefreshToken): Promise<void>;
  /**
   * Атомарна ротація в одній транзакції: відкликає старий токен, лише якщо він ще активний,
   * і зберігає новий. Повертає false, якщо старий токен уже відкликав паралельний запит.
   */
  rotate(oldTokenId: string, next: RefreshToken, now: Date): Promise<boolean>;
  /** Анулює всі активні refresh token користувача (реакція на повторне використання). */
  revokeAllForUser(userId: string, now: Date): Promise<number>;
}

export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  verify(hash: string, plain: string): Promise<boolean>;
  /** Перевірка з фіктивним хешем, щоб час відповіді не розкривав, що e-mail не існує. */
  verifyDummy(plain: string): Promise<void>;
}

export interface CommonPasswordPolicy {
  isCommon(plain: string): boolean;
}

export interface AccessTokenIssuer {
  issue(subject: { userId: string; role: Role }): Promise<{ token: string; expiresInSeconds: number }>;
}

export interface RefreshTokenGenerator {
  /** Випадкові 256 біт (base64url) і їхній SHA-256 хеш для збереження. */
  generate(): { token: string; hash: string };
  hash(token: string): string;
}

export interface IdGenerator {
  next(): string;
}

export interface Clock {
  now(): Date;
}

export const USER_REPOSITORY = Symbol('UserRepository');
export const REFRESH_TOKEN_REPOSITORY = Symbol('RefreshTokenRepository');
export const PASSWORD_HASHER = Symbol('PasswordHasher');
export const COMMON_PASSWORD_POLICY = Symbol('CommonPasswordPolicy');
export const ACCESS_TOKEN_ISSUER = Symbol('AccessTokenIssuer');
export const REFRESH_TOKEN_GENERATOR = Symbol('RefreshTokenGenerator');
export const ID_GENERATOR = Symbol('IdGenerator');
export const CLOCK = Symbol('Clock');
export const AUTH_SETTINGS = Symbol('AuthSettings');

export interface AuthSettings {
  refreshTokenTtlMs: number;
}
