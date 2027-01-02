import { RefreshToken } from './refresh-token.js';

const now = new Date('2027-01-10T10:00:00Z');
const token = () =>
  RefreshToken.issue({ id: 't1', userId: 'u1', tokenHash: 'h', familyId: 'f1', now, ttlMs: 1000 });

describe('RefreshToken', () => {
  it('is active until it expires', () => {
    expect(token().stateAt(new Date(now.getTime() + 999))).toBe('active');
    expect(token().stateAt(new Date(now.getTime() + 1000))).toBe('expired');
  });

  it('reports revoked before expired, so reuse of an old token is detected', () => {
    const revoked = RefreshToken.restore({ ...token().toSnapshot(), revokedAt: now });
    expect(revoked.stateAt(new Date(now.getTime() + 5000))).toBe('revoked');
  });
});
