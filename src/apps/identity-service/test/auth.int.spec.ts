import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { configureHttpApp, JwksTokenVerifier } from '@f2/common';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { loadIdentityConfig } from '../src/config.js';

/**
 * Інтеграційний тест API-REQ-01…03: Nest-застосунок повністю, справжні Argon2id, JWT RS256
 * та PostgreSQL 16 у контейнері (міграції виконуються під час старту).
 */
describe('Identity Service (integration, PostgreSQL)', () => {
  let pg: StartedPostgreSqlContainer;
  let app: INestApplication;
  let baseUrl: string;

  const email = 'Student@Example.com';
  const password = 'violet-kettle-orbit-42';

  beforeAll(async () => {
    pg = await new PostgreSqlContainer('postgres:16-alpine').start();
    const config = loadIdentityConfig({
      NODE_ENV: 'test',
      LOG_LEVEL: 'error',
      DATABASE_URL: pg.getConnectionUri(),
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] }).compile();
    app = configureHttpApp(moduleRef.createNestApplication({ logger: false }));
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  const http = () => request(app.getHttpServer());

  function refreshCookie(res: request.Response): string {
    const header = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const cookie = header.find((c) => c.startsWith('refresh_token='));
    expect(cookie).toBeDefined();
    return cookie!.split(';')[0]!;
  }

  it('GET /health/ready checks the database', async () => {
    await http().get('/health/live').expect(200);
    await http()
      .get('/health/ready')
      .expect(200, { status: 'ok', checks: { database: 'up' } });
  });

  it('POST /api/v1/auth/register creates a STUDENT (201) and never returns the hash', async () => {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email, password, displayName: 'Student One' })
      .expect(201);
    expect(res.body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      email: 'student@example.com',
      displayName: 'Student One',
      role: 'STUDENT',
      createdAt: expect.any(String),
    });
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|password/i);
  });

  it('rejects a duplicate e-mail case-insensitively (409 problem+json)', async () => {
    const res = await http()
      .post('/api/v1/auth/register')
      .send({ email: 'STUDENT@example.com', password, displayName: 'Dup' })
      .expect(409);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({ status: 409, code: 'EMAIL_ALREADY_REGISTERED' });
  });

  it('rejects unknown fields, short and common passwords (400)', async () => {
    await http()
      .post('/api/v1/auth/register')
      .send({ email: 'x@example.com', password, displayName: 'X', role: 'ADMIN' })
      .expect(400);
    await http()
      .post('/api/v1/auth/register')
      .send({ email: 'x@example.com', password: 'short', displayName: 'X' })
      .expect(400);
    const common = await http()
      .post('/api/v1/auth/register')
      .send({ email: 'x@example.com', password: 'password1234', displayName: 'X' })
      .expect(400);
    expect(common.body.code).toBe('PASSWORD_TOO_COMMON');
  });

  it('login issues a JWT verifiable via JWKS and a secure refresh cookie; refresh rotates; reuse revokes all', async () => {
    const login = await http().post('/api/v1/auth/login').send({ email, password }).expect(200);
    expect(login.body).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    expect(login.headers['cache-control']).toBe('no-store');

    const setCookie = ([] as string[]).concat(login.headers['set-cookie'] ?? []).join('\n');
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(setCookie).toMatch(/Max-Age=604800/);

    // Інші сервіси перевіряють токен через JWKS — тим самим класом з @f2/common.
    const verifier = new JwksTokenVerifier({
      jwksUrl: `${baseUrl}/.well-known/jwks.json`,
      issuer: 'f2-identity',
      audience: 'f2-platform',
    });
    const user = await verifier.verify(login.body.accessToken);
    expect(user.role).toBe('STUDENT');

    const first = refreshCookie(login);
    const rotated = await http().post('/api/v1/auth/refresh').set('Cookie', first).expect(200);
    const second = refreshCookie(rotated);
    expect(second).not.toBe(first);

    // Повторне використання першого (відкликаного) токена: 401 і анулювання всіх токенів.
    await http().post('/api/v1/auth/refresh').set('Cookie', first).expect(401);
    await http().post('/api/v1/auth/refresh').set('Cookie', second).expect(401);
    await http().post('/api/v1/auth/refresh').expect(401);
  });

  it('returns identical 401 for unknown e-mail and wrong password, and locks after 10 failures', async () => {
    const unknown = await http()
      .post('/api/v1/auth/login')
      .send({ email: 'nobody@example.com', password })
      .expect(401);
    const wrong = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: 'wrong-password' })
      .expect(401);
    expect(unknown.body.detail).toBe(wrong.body.detail);

    for (let i = 0; i < 9; i++) {
      await http().post('/api/v1/auth/login').send({ email, password: 'wrong-password' }).expect(401);
    }
    // 10 невдалих спроб — правильний пароль тепер теж відхиляється.
    await http().post('/api/v1/auth/login').send({ email, password }).expect(401);
  });

  it('serves JWKS without private key material', async () => {
    const res = await http().get('/.well-known/jwks.json').expect(200);
    expect(res.body.keys).toHaveLength(1);
    expect(res.body.keys[0]).toMatchObject({ kty: 'RSA', alg: 'RS256', use: 'sig' });
    expect(res.body.keys[0]).not.toHaveProperty('d');
  });
});
