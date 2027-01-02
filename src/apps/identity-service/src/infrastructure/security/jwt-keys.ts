import { generateKeyPairSync } from 'node:crypto';
import {
  calculateJwkThumbprint,
  exportJWK,
  importJWK,
  importPKCS8,
  type JWK,
  type CryptoKey as JoseKey,
  SignJWT,
} from 'jose';
import { v4 as uuidv4 } from 'uuid';
import type { AccessTokenIssuer } from '../../application/ports.js';

export const JWT_ALG = 'RS256';

export interface JwtSettings {
  issuer: string;
  audience: string;
  accessTokenTtlSeconds: number;
}

/**
 * Ключ підпису access token (RSA 2048, RS256) і його публічна частина для JWKS.
 * kid — JWK thumbprint (RFC 7638), тому однаковий ключ завжди має однаковий kid.
 */
export class JwtKeyStore {
  private constructor(
    readonly privateKey: JoseKey,
    readonly publicKey: JoseKey,
    readonly kid: string,
    private readonly publicJwk: JWK,
  ) {}

  static async fromPem(pkcs8Pem: string): Promise<JwtKeyStore> {
    const privateKey = await importPKCS8(pkcs8Pem, JWT_ALG, { extractable: true });
    const jwk = await exportJWK(privateKey);
    if (jwk.kty !== 'RSA' || !jwk.n || !jwk.e) throw new Error('JWT signing key must be an RSA private key');
    const publicJwk: JWK = { kty: 'RSA', n: jwk.n, e: jwk.e };
    const kid = await calculateJwkThumbprint(publicJwk, 'sha256');
    const publicKey = (await importJWK(publicJwk, JWT_ALG)) as JoseKey;
    return new JwtKeyStore(privateKey, publicKey, kid, { ...publicJwk, kid, alg: JWT_ALG, use: 'sig' });
  }

  /** Лише для розробки й тестів: ключ живе до перезапуску сервісу. */
  static generateEphemeral(): Promise<JwtKeyStore> {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    return JwtKeyStore.fromPem(privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
  }

  /** Вміст /.well-known/jwks.json: лише публічні параметри n та e. */
  jwks(): { keys: JWK[] } {
    return { keys: [{ ...this.publicJwk }] };
  }
}

/** Access token: JWT RS256 з claims sub, role, iat, exp, jti і заголовком kid (Розділ 2.4.2). */
export class JoseAccessTokenIssuer implements AccessTokenIssuer {
  constructor(
    private readonly keys: JwtKeyStore,
    private readonly settings: JwtSettings,
  ) {}

  async issue(subject: {
    userId: string;
    role: string;
  }): Promise<{ token: string; expiresInSeconds: number }> {
    const ttl = this.settings.accessTokenTtlSeconds;
    const token = await new SignJWT({ role: subject.role })
      .setProtectedHeader({ alg: JWT_ALG, kid: this.keys.kid, typ: 'JWT' })
      .setSubject(subject.userId)
      .setIssuer(this.settings.issuer)
      .setAudience(this.settings.audience)
      .setIssuedAt()
      .setExpirationTime(`${ttl}s`)
      .setJti(uuidv4())
      .sign(this.keys.privateKey);
    return { token, expiresInSeconds: ttl };
  }
}
