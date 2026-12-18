import { createRemoteJWKSet, jwtVerify } from 'jose';
import { type AuthUser, ROLES, type Role, type TokenVerifier } from './auth.types.js';

export interface JwksVerifierOptions {
  /** URL JWKS Identity Service, напр. http://identity-service:3000/.well-known/jwks.json */
  jwksUrl: string;
  issuer: string;
  audience: string;
}

/**
 * Перевірка JWT RS256 за публічними ключами JWKS (2.4.2): лише alg=RS256,
 * ключі кешуються на 10 хв, тому недоступність Identity Service не зупиняє перевірку.
 */
export class JwksTokenVerifier implements TokenVerifier {
  private jwks?: ReturnType<typeof createRemoteJWKSet>;

  constructor(private readonly options: JwksVerifierOptions) {}

  async verify(token: string): Promise<AuthUser> {
    this.jwks ??= createRemoteJWKSet(new URL(this.options.jwksUrl), {
      cacheMaxAge: 10 * 60 * 1000,
      cooldownDuration: 30 * 1000,
    });
    const { payload } = await jwtVerify(token, this.jwks, {
      algorithms: ['RS256'],
      issuer: this.options.issuer,
      audience: this.options.audience,
    });
    const role = payload.role;
    if (typeof payload.sub !== 'string' || !ROLES.includes(role as Role)) {
      throw new Error('Token is missing sub or has an unknown role');
    }
    return { sub: payload.sub, role: role as Role };
  }
}
