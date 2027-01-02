import { EmailAlreadyRegisteredError } from '../../domain/errors.js';
import { RefreshToken } from '../../domain/refresh-token.js';
import { User } from '../../domain/user.js';
import type {
  AccessTokenIssuer,
  Clock,
  CommonPasswordPolicy,
  IdGenerator,
  PasswordHasher,
  RefreshTokenGenerator,
  RefreshTokenRepository,
  UserRepository,
} from '../ports.js';

/** In-memory реалізації портів для unit-тестів use cases. */

export class InMemoryUserRepository implements UserRepository {
  readonly rows = new Map<string, ReturnType<User['toSnapshot']>>();

  async findByEmail(email: string) {
    const row = [...this.rows.values()].find((u) => u.email.toLowerCase() === email.toLowerCase());
    return row ? User.restore(row) : null;
  }
  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? User.restore(row) : null;
  }
  async insert(user: User) {
    if (await this.findByEmail(user.email)) throw new EmailAlreadyRegisteredError();
    this.rows.set(user.id, user.toSnapshot());
  }
  async updateIfVersionMatches(user: User) {
    const stored = this.rows.get(user.id);
    if (!stored || stored.version !== user.version) return false;
    this.rows.set(user.id, { ...user.toSnapshot(), version: user.version + 1 });
    return true;
  }
}

export class InMemoryRefreshTokenRepository implements RefreshTokenRepository {
  readonly rows = new Map<string, ReturnType<RefreshToken['toSnapshot']>>();

  async findByHash(tokenHash: string) {
    const row = [...this.rows.values()].find((t) => t.tokenHash === tokenHash);
    return row ? RefreshToken.restore(row) : null;
  }
  async insert(token: RefreshToken) {
    this.rows.set(token.id, token.toSnapshot());
  }
  async rotate(oldTokenId: string, next: RefreshToken, now: Date) {
    const old = this.rows.get(oldTokenId);
    if (!old || old.revokedAt !== null) return false;
    this.rows.set(oldTokenId, { ...old, revokedAt: now });
    this.rows.set(next.id, next.toSnapshot());
    return true;
  }
  async revokeAllForUser(userId: string, now: Date) {
    let count = 0;
    for (const [id, row] of this.rows) {
      if (row.userId === userId && row.revokedAt === null) {
        this.rows.set(id, { ...row, revokedAt: now });
        count++;
      }
    }
    return count;
  }
  active(userId: string) {
    return [...this.rows.values()].filter((t) => t.userId === userId && t.revokedAt === null);
  }
}

/** Детермінований «хеш» для швидких тестів; справжній Argon2id перевіряє інтеграційний тест. */
export class FakePasswordHasher implements PasswordHasher {
  dummyCalls = 0;
  async hash(plain: string) {
    return `hashed:${plain}`;
  }
  async verify(hash: string, plain: string) {
    return hash === `hashed:${plain}`;
  }
  async verifyDummy() {
    this.dummyCalls++;
  }
}

export class FixedPasswordPolicy implements CommonPasswordPolicy {
  constructor(private readonly common: string[] = ['password1234']) {}
  isCommon(plain: string) {
    return this.common.includes(plain.toLowerCase());
  }
}

export class FakeAccessTokenIssuer implements AccessTokenIssuer {
  async issue(subject: { userId: string; role: string }) {
    return { token: `jwt:${subject.userId}:${subject.role}`, expiresInSeconds: 900 };
  }
}

export class SequentialRefreshTokenGenerator implements RefreshTokenGenerator {
  private n = 0;
  generate() {
    const token = `rt-${++this.n}`;
    return { token, hash: this.hash(token) };
  }
  hash(token: string) {
    return `h(${token})`;
  }
}

export class SequentialIds implements IdGenerator {
  private n = 0;
  next() {
    return `00000000-0000-7000-8000-${String(++this.n).padStart(12, '0')}`;
  }
}

export class ManualClock implements Clock {
  constructor(private current = new Date('2027-01-10T10:00:00Z')) {}
  now() {
    return new Date(this.current);
  }
  advance(ms: number) {
    this.current = new Date(this.current.getTime() + ms);
  }
}
