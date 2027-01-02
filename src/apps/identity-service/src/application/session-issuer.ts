import { RefreshToken } from '../domain/refresh-token.js';
import type { User } from '../domain/user.js';
import type { AccessTokenIssuer, IdGenerator, RefreshTokenGenerator } from './ports.js';

export interface IssuedSession {
  accessToken: string;
  expiresInSeconds: number;
  /** Відкритий refresh token — лише для cookie, у БД потрапляє його хеш. */
  refreshToken: string;
  refreshTokenMaxAgeMs: number;
}

/** Створює пару токенів (SRS-FUN-02): access JWT і новий refresh token у вказаній сім'ї. */
export class SessionIssuer {
  constructor(
    private readonly accessTokens: AccessTokenIssuer,
    private readonly refreshTokens: RefreshTokenGenerator,
    private readonly ids: IdGenerator,
    private readonly refreshTokenTtlMs: number,
  ) {}

  async issue(
    user: Pick<User, 'id' | 'role'>,
    familyId: string,
    now: Date,
  ): Promise<{ session: IssuedSession; refreshToken: RefreshToken }> {
    const access = await this.accessTokens.issue({ userId: user.id, role: user.role });
    const { token, hash } = this.refreshTokens.generate();
    const refreshToken = RefreshToken.issue({
      id: this.ids.next(),
      userId: user.id,
      tokenHash: hash,
      familyId,
      now,
      ttlMs: this.refreshTokenTtlMs,
    });
    return {
      session: {
        accessToken: access.token,
        expiresInSeconds: access.expiresInSeconds,
        refreshToken: token,
        refreshTokenMaxAgeMs: this.refreshTokenTtlMs,
      },
      refreshToken,
    };
  }
}
