import { readRefreshCookie } from './refresh-cookie.js';

describe('readRefreshCookie', () => {
  it('extracts refresh_token among other cookies', () => {
    expect(readRefreshCookie('theme=dark; refresh_token=abc-DEF_123; x=1')).toBe('abc-DEF_123');
  });

  it('ignores missing, empty and oversized values', () => {
    expect(readRefreshCookie(undefined)).toBeUndefined();
    expect(readRefreshCookie('other=1')).toBeUndefined();
    expect(readRefreshCookie('refresh_token=')).toBeUndefined();
    expect(readRefreshCookie(`refresh_token=${'a'.repeat(200)}`)).toBeUndefined();
  });
});
