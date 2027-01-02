import { LOGIN_LOCKOUT, User } from './user.js';

const MIN = 60_000;
const t0 = new Date('2027-01-10T10:00:00Z');
const at = (ms: number) => new Date(t0.getTime() + ms);

function newUser() {
  return User.register({ id: 'u1', email: 'a@b.c', passwordHash: 'h', displayName: '  Ann  ', now: t0 });
}

describe('User', () => {
  it('registers as an active STUDENT with a trimmed display name (SRS-FUN-01)', () => {
    const u = newUser();
    expect(u.role).toBe('STUDENT');
    expect(u.status).toBe('ACTIVE');
    expect(u.displayName).toBe('Ann');
    expect(u.canAttemptLogin(t0)).toBe(true);
  });

  it('locks the account for 15 min on the 10th failure within 15 min', () => {
    const u = newUser();
    for (let i = 0; i < LOGIN_LOCKOUT.maxFailedAttempts - 1; i++) u.recordFailedLogin(at(i * MIN));
    expect(u.isLocked(at(9 * MIN))).toBe(false);

    u.recordFailedLogin(at(9 * MIN));
    expect(u.isLocked(at(9 * MIN))).toBe(true);
    expect(u.canAttemptLogin(at(23 * MIN))).toBe(false);
    expect(u.canAttemptLogin(at(24 * MIN + 1))).toBe(true);
  });

  it('starts a new window when failures are more than 15 min apart', () => {
    const u = newUser();
    for (let i = 0; i < 9; i++) u.recordFailedLogin(at(i * MIN));
    // 10-та спроба через 16 хв після першої — нове вікно, блокування немає
    u.recordFailedLogin(at(16 * MIN));
    expect(u.isLocked(at(16 * MIN))).toBe(false);
    expect(u.toSnapshot().failedLoginAttempts).toBe(1);
  });

  it('resets the failure counter after a successful login', () => {
    const u = newUser();
    u.recordFailedLogin(t0);
    expect(u.recordSuccessfulLogin(at(MIN))).toBe(true);
    expect(u.toSnapshot()).toMatchObject({
      failedLoginAttempts: 0,
      firstFailedLoginAt: null,
      lockedUntil: null,
    });
    expect(u.recordSuccessfulLogin(at(2 * MIN))).toBe(false);
  });

  it('does not allow login for a non-active account', () => {
    const u = User.restore({ ...newUser().toSnapshot(), status: 'BLOCKED' });
    expect(u.canAttemptLogin(t0)).toBe(false);
  });
});
