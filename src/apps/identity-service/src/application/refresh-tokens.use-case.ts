import { InvalidRefreshTokenError } from '../domain/errors.js';
import type { Clock, RefreshTokenGenerator, RefreshTokenRepository, UserRepository } from './ports.js';
import type { IssuedSession, SessionIssuer } from './session-issuer.js';

/**
 * API-REQ-03 / SRS-FUN-03: ротація refresh token.
 * Кожен токен одноразовий; повторне використання відкликаного токена вважається
 * викраденням, і всі refresh token користувача анулюються (Розділ 2.4.2).
 */
export class RefreshTokensUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly generator: RefreshTokenGenerator,
    private readonly sessions: SessionIssuer,
    private readonly clock: Clock,
  ) {}

  async execute(presentedToken: string | undefined): Promise<IssuedSession> {
    if (!presentedToken) throw new InvalidRefreshTokenError();
    const now = this.clock.now();

    const current = await this.refreshTokens.findByHash(this.generator.hash(presentedToken));
    if (!current) throw new InvalidRefreshTokenError();

    const state = current.stateAt(now);
    if (state === 'revoked') {
      await this.refreshTokens.revokeAllForUser(current.userId, now);
      throw new InvalidRefreshTokenError();
    }
    if (state === 'expired') throw new InvalidRefreshTokenError();

    const user = await this.users.findById(current.userId);
    if (!user || user.status !== 'ACTIVE') {
      await this.refreshTokens.revokeAllForUser(current.userId, now);
      throw new InvalidRefreshTokenError();
    }

    const { session, refreshToken } = await this.sessions.issue(user, current.familyId, now);
    const rotated = await this.refreshTokens.rotate(current.id, refreshToken, now);
    if (!rotated) {
      // Інший запит щойно використав цей самий токен: це теж повторне використання.
      await this.refreshTokens.revokeAllForUser(current.userId, now);
      throw new InvalidRefreshTokenError();
    }
    return session;
  }
}
