import { createLocalJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
import { Argon2PasswordHasher } from './argon2-password-hasher.js';
import { CommonPasswordList } from './common-password-list.js';
import { JoseAccessTokenIssuer, JwtKeyStore } from './jwt-keys.js';
import { LocalTokenVerifier } from './local-token-verifier.js';
import { CryptoRefreshTokenGenerator } from './refresh-token-generator.js';

const settings = { issuer: 'f2-identity', audience: 'f2-platform', accessTokenTtlSeconds: 900 };

describe('Argon2PasswordHasher (SRS-NFR-SEC-03)', () => {
  it('produces an Argon2id hash with the OWASP parameters and verifies it', async () => {
    const hasher = new Argon2PasswordHasher();
    const hash = await hasher.hash('correct horse battery');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    await expect(hasher.verify(hash, 'correct horse battery')).resolves.toBe(true);
    await expect(hasher.verify(hash, 'wrong')).resolves.toBe(false);
    await expect(hasher.verify('not-a-hash', 'x')).resolves.toBe(false);
  });
});

describe('JWT RS256 (SRS-NFR-SEC-02)', () => {
  it('signs tokens that verify against the published JWKS with sub, role, jti and kid', async () => {
    const keys = await JwtKeyStore.generateEphemeral();
    const { token, expiresInSeconds } = await new JoseAccessTokenIssuer(keys, settings).issue({
      userId: 'u1',
      role: 'AUTHOR',
    });
    expect(expiresInSeconds).toBe(900);
    expect(decodeProtectedHeader(token)).toMatchObject({ alg: 'RS256', kid: keys.kid });

    const jwks = keys.jwks();
    expect(jwks.keys[0]).not.toHaveProperty('d');
    const { payload } = await jwtVerify(token, createLocalJWKSet(jwks), {
      algorithms: ['RS256'],
      issuer: 'f2-identity',
      audience: 'f2-platform',
    });
    expect(payload).toMatchObject({ sub: 'u1', role: 'AUTHOR' });
    expect(payload.exp! - payload.iat!).toBe(900);
    expect(typeof payload.jti).toBe('string');

    await expect(new LocalTokenVerifier(keys, settings).verify(token)).resolves.toEqual({
      sub: 'u1',
      role: 'AUTHOR',
    });
  });

  it('rejects a token signed by another key', async () => {
    const issuerKeys = await JwtKeyStore.generateEphemeral();
    const otherKeys = await JwtKeyStore.generateEphemeral();
    const { token } = await new JoseAccessTokenIssuer(issuerKeys, settings).issue({
      userId: 'u1',
      role: 'ADMIN',
    });
    await expect(new LocalTokenVerifier(otherKeys, settings).verify(token)).rejects.toThrow();
  });
});

describe('CryptoRefreshTokenGenerator', () => {
  it('generates 256-bit tokens and stores only a SHA-256 hex hash', () => {
    const gen = new CryptoRefreshTokenGenerator();
    const a = gen.generate();
    const b = gen.generate();
    expect(Buffer.from(a.token, 'base64url')).toHaveLength(32);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.hash).toBe(gen.hash(a.token));
    expect(a.token).not.toBe(b.token);
  });
});

describe('CommonPasswordList', () => {
  it('flags passwords from the common-passwords dictionary case-insensitively', () => {
    const list = new CommonPasswordList();
    expect(list.isCommon('password')).toBe(true);
    expect(list.isCommon('QWERTY123456')).toBe(true);
    expect(list.isCommon('password1234')).toBe(true);
    expect(list.isCommon('violet-kettle-orbit-42')).toBe(false);
  });
});
