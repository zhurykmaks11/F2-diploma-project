import 'reflect-metadata';
import { Body, Controller, Get, type INestApplication, Module, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { IsEmail, IsString, MinLength } from 'class-validator';
import request from 'supertest';
import {
  type AuthUser,
  configureHttpApp,
  CurrentUser,
  JwtAuthGuard,
  MetricsController,
  Public,
  Roles,
  RolesGuard,
  TOKEN_VERIFIER,
  type TokenVerifier,
} from '../src/index.js';

const ADMIN_TOKEN = 'admin.token.sig';
const STUDENT_TOKEN = 'student.token.sig';

class FakeVerifier implements TokenVerifier {
  async verify(token: string): Promise<AuthUser> {
    if (token === ADMIN_TOKEN) return { sub: 'a1', role: 'ADMIN' };
    if (token === STUDENT_TOKEN) return { sub: 's1', role: 'STUDENT' };
    throw new Error('invalid');
  }
}

class RegisterDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(12) password!: string;
}

@Controller()
class DemoController {
  @Public()
  @Get('health')
  health() {
    return { status: 'ok' };
  }

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return { email: dto.email };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  @Roles('ADMIN')
  @Get('admin/stats')
  stats() {
    return { ok: true };
  }
}

@Module({
  controllers: [DemoController, MetricsController],
  providers: [
    { provide: TOKEN_VERIFIER, useClass: FakeVerifier },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
class DemoModule {}

describe('configureHttpApp (інтеграційний тест наскрізних механізмів)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [DemoModule] }).compile();
    app = configureHttpApp(moduleRef.createNestApplication());
    await app.init();
  });

  afterAll(() => app.close());

  it('health і metrics доступні без префікса та без токена', async () => {
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok' });
    const metrics = await request(app.getHttpServer()).get('/metrics').expect(200);
    expect(metrics.text).toContain('http_request_duration_seconds');
  });

  it('deny by default: захищений маршрут без токена → 401 problem+json', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/me').expect(401);
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({ status: 401, title: 'Unauthorized', instance: '/api/v1/me' });
    expect(res.body.correlationId).toBe(res.headers['x-correlation-id']);
  });

  it('прокидає X-Correlation-Id від Gateway', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${STUDENT_TOKEN}`)
      .set('X-Correlation-Id', 'gw-1234567890')
      .expect(200);
    expect(res.headers['x-correlation-id']).toBe('gw-1234567890');
    expect(res.body).toEqual({ sub: 's1', role: 'STUDENT' });
  });

  it('RBAC: студент на адмінський маршрут → 403, адміністратор → 200', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${STUDENT_TOKEN}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/admin/stats')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`)
      .expect(200);
  });

  it('валідація DTO і заборона зайвих полів (Mass Assignment) → 400 з errors[]', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/register')
      .send({ email: 'not-an-email', password: 'short', role: 'ADMIN' })
      .expect(400);
    const fields = (res.body.errors as Array<{ field: string }>).map((e) => e.field).sort();
    expect(fields).toEqual(['email', 'password', 'role']);
  });

  it('helmet: прибирає X-Powered-By і додає захисні заголовки', async () => {
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
