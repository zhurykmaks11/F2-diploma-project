import { type AuthUser, ROLES, type Role, type TokenVerifier } from '@f2/common';
import { jwtVerify } from 'jose';
import { JWT_ALG, type JwtKeyStore, type JwtSettings } from './jwt-keys.js';

/**
 * Перевірка access token усередині Identity Service власним ключем, без запиту до JWKS.
 * Інші сервіси використовують JwksTokenVerifier з @f2/common.
 */
export class LocalTokenVerifier implements TokenVerifier {
  constructor(
    private readonly keys: JwtKeyStore,
    private readonly settings: Pick<JwtSettings, 'issuer' | 'audience'>,
  ) {}

  async verify(token: string): Promise<AuthUser> {
    const { payload } = await jwtVerify(token, this.keys.publicKey, {
      algorithms: [JWT_ALG],
      issuer: this.settings.issuer,
      audience: this.settings.audience,
    });
    if (typeof payload.sub !== 'string' || !ROLES.includes(payload.role as Role)) {
      throw new Error('Token is missing sub or has an unknown role');
    }
    return { sub: payload.sub, role: payload.role as Role };
  }
}
