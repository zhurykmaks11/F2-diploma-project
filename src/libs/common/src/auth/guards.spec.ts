import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { AuthUser, TokenVerifier } from './auth.types.js';
import { IS_PUBLIC, ROLES_KEY } from './decorators.js';
import { JwtAuthGuard, RolesGuard } from './guards.js';

const TOKEN = 'aaa.bbb.ccc';
const student: AuthUser = { sub: 'u1', role: 'STUDENT' };

function context(headers: Record<string, string> = {}, user?: AuthUser) {
  const req: { headers: Record<string, string>; user?: AuthUser } = { headers, user };
  return {
    req,
    ctx: {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => req }),
    } as never,
  };
}

function reflectorWith(meta: Record<string, unknown>): Reflector {
  return { getAllAndOverride: (key: string) => meta[key] } as unknown as Reflector;
}

describe('JwtAuthGuard', () => {
  const verifier: TokenVerifier = {
    verify: vi.fn(async (token: string) => {
      if (token !== TOKEN) throw new Error('bad signature');
      return student;
    }),
  };

  it('пропускає @Public() маршрути без токена', async () => {
    const guard = new JwtAuthGuard(reflectorWith({ [IS_PUBLIC]: true }), verifier);
    await expect(guard.canActivate(context().ctx)).resolves.toBe(true);
  });

  it('deny by default: без заголовка Authorization → 401', async () => {
    const guard = new JwtAuthGuard(reflectorWith({}), verifier);
    await expect(guard.canActivate(context().ctx)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('невалідний підпис → 401', async () => {
    const guard = new JwtAuthGuard(reflectorWith({}), verifier);
    await expect(
      guard.canActivate(context({ authorization: 'Bearer xxx.yyy.zzz' }).ctx),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('валідний токен — користувач записується в запит', async () => {
    const guard = new JwtAuthGuard(reflectorWith({}), verifier);
    const { ctx, req } = context({ authorization: `Bearer ${TOKEN}` });
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.user).toEqual(student);
  });
});

describe('RolesGuard', () => {
  it('без @Roles() — доступ дозволено', () => {
    expect(new RolesGuard(reflectorWith({})).canActivate(context({}, student).ctx)).toBe(true);
  });

  it('роль не входить до дозволених → 403', () => {
    const guard = new RolesGuard(reflectorWith({ [ROLES_KEY]: ['ADMIN'] }));
    expect(() => guard.canActivate(context({}, student).ctx)).toThrow(ForbiddenException);
  });

  it('потрібна роль є → доступ дозволено', () => {
    const guard = new RolesGuard(reflectorWith({ [ROLES_KEY]: ['STUDENT', 'AUTHOR'] }));
    expect(guard.canActivate(context({}, student).ctx)).toBe(true);
  });
});
