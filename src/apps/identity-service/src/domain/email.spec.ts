import { normalizeEmail } from './email.js';

describe('normalizeEmail', () => {
  it('trims and lower-cases the address', () => {
    expect(normalizeEmail('  Student@Example.COM ')).toBe('student@example.com');
  });
});
