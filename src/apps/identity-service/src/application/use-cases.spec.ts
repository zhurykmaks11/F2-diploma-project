import {
  CommonPasswordError,
  EmailAlreadyRegisteredError,
  InvalidCredentialsError,
  InvalidRefreshTokenError,
} from '../domain/errors.js';
import { LoginUseCase } from './login.use-case.js';
import { RefreshTokensUseCase } from './refresh-tokens.use-case.js';
import { RegisterUserUseCase } from './register-user.use-case.js';
import { SessionIssuer } from './session-issuer.js';
import {
  FakeAccessTokenIssuer,
  FakePasswordHasher,
  FixedPasswordPolicy,
  InMemoryRefreshTokenRepository,
  InMemoryUserRepository,
  ManualClock,
  SequentialIds,
  SequentialRefreshTokenGenerator,
} from './testing/in-memory.js';

const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = 'correct horse battery';

function setup() {
  const users = new InMemoryUserRepository();
  const tokens = new InMemoryRefreshTokenRepository();
  const hasher = new FakePasswordHasher();
  const ids = new SequentialIds();
  const clock = new ManualClock();
  const generator = new SequentialRefreshTokenGenerator();
  const sessions = new SessionIssuer(new FakeAccessTokenIssuer(), generator, ids, 7 * DAY);
  return {
    users,
    tokens,
    hasher,
    clock,
    register: new RegisterUserUseCase(users, hasher, new FixedPasswordPolicy(), ids, clock),
    login: new LoginUseCase(users, tokens, hasher, sessions, ids, clock),
    refresh: new RefreshTokensUseCase(users, tokens, generator, sessions, clock),
  };
}

describe('RegisterUserUseCase (API-REQ-01)', () => {
  it('stores a normalized e-mail and a password hash, never the password', async () => {
    const { register, users } = setup();
    const user = await register.execute({
      email: ' Ann@Example.com',
      password: PASSWORD,
      displayName: 'Ann',
    });
    const row = users.rows.get(user.id)!;
    expect(row.email).toBe('ann@example.com');
    expect(row.passwordHash).not.toBe(PASSWORD);
    expect(row.role).toBe('STUDENT');
  });

  it('rejects a duplicate e-mail regardless of case (409)', async () => {
    const { register } = setup();
    await register.execute({ email: 'ann@example.com', password: PASSWORD, displayName: 'Ann' });
    await expect(
      register.execute({ email: 'ANN@example.com', password: PASSWORD, displayName: 'Ann 2' }),
    ).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
  });

  it('rejects a password from the common-passwords list (400)', async () => {
    const { register } = setup();
    await expect(
      register.execute({ email: 'a@b.c', password: 'Password1234', displayName: 'A' }),
    ).rejects.toBeInstanceOf(CommonPasswordError);
  });
});

describe('LoginUseCase (API-REQ-02)', () => {
  async function registered() {
    const ctx = setup();
    const user = await ctx.register.execute({
      email: 'ann@example.com',
      password: PASSWORD,
      displayName: 'Ann',
    });
    return { ...ctx, user };
  }

  it('issues an access token and stores only the hash of the refresh token', async () => {
    const { login, tokens, user } = await registered();
    const session = await login.execute({ email: 'ANN@example.com', password: PASSWORD });
    expect(session.accessToken).toBe(`jwt:${user.id}:STUDENT`);
    expect(session.expiresInSeconds).toBe(900);
    const [stored] = tokens.active(user.id);
    expect(stored!.tokenHash).toBe(`h(${session.refreshToken})`);
  });

  it('returns the same error for an unknown e-mail and a wrong password', async () => {
    const { login, hasher } = await registered();
    const unknown = login.execute({ email: 'nobody@example.com', password: PASSWORD });
    const wrong = login.execute({ email: 'ann@example.com', password: 'wrong password!' });
    await expect(unknown).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(wrong).rejects.toBeInstanceOf(InvalidCredentialsError);
    expect(hasher.dummyCalls).toBe(1);
  });

  it('locks the account after 10 failures: even the correct password is rejected for 15 min', async () => {
    const { login, clock } = await registered();
    for (let i = 0; i < 10; i++) {
      await expect(
        login.execute({ email: 'ann@example.com', password: 'wrong password!' }),
      ).rejects.toThrow();
    }
    await expect(login.execute({ email: 'ann@example.com', password: PASSWORD })).rejects.toBeInstanceOf(
      InvalidCredentialsError,
    );
    clock.advance(15 * 60 * 1000 + 1);
    await expect(login.execute({ email: 'ann@example.com', password: PASSWORD })).resolves.toBeDefined();
  });
});

describe('RefreshTokensUseCase (API-REQ-03)', () => {
  async function loggedIn() {
    const ctx = setup();
    const user = await ctx.register.execute({
      email: 'ann@example.com',
      password: PASSWORD,
      displayName: 'Ann',
    });
    const session = await ctx.login.execute({ email: 'ann@example.com', password: PASSWORD });
    return { ...ctx, user, session };
  }

  it('rotates the token: the old one is revoked and a new one issued in the same family', async () => {
    const { refresh, tokens, user, session } = await loggedIn();
    const next = await refresh.execute(session.refreshToken);
    expect(next.refreshToken).not.toBe(session.refreshToken);
    const active = tokens.active(user.id);
    expect(active).toHaveLength(1);
    expect(active[0]!.tokenHash).toBe(`h(${next.refreshToken})`);
    const families = new Set([...tokens.rows.values()].map((t) => t.familyId));
    expect(families.size).toBe(1);
  });

  it('on reuse of a revoked token revokes every refresh token of the user', async () => {
    const { refresh, tokens, user, session } = await loggedIn();
    const next = await refresh.execute(session.refreshToken);
    await expect(refresh.execute(session.refreshToken)).rejects.toBeInstanceOf(InvalidRefreshTokenError);
    expect(tokens.active(user.id)).toHaveLength(0);
    await expect(refresh.execute(next.refreshToken)).rejects.toBeInstanceOf(InvalidRefreshTokenError);
  });

  it('rejects a missing, unknown or expired token', async () => {
    const { refresh, clock, session } = await loggedIn();
    await expect(refresh.execute(undefined)).rejects.toBeInstanceOf(InvalidRefreshTokenError);
    await expect(refresh.execute('unknown')).rejects.toBeInstanceOf(InvalidRefreshTokenError);
    clock.advance(7 * DAY);
    await expect(refresh.execute(session.refreshToken)).rejects.toBeInstanceOf(InvalidRefreshTokenError);
  });
});
