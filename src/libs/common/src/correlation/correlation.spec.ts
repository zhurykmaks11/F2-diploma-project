import { getCorrelationId, normalizeCorrelationId, runWithCorrelationId } from './correlation.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('correlation id', () => {
  it('приймає коректний ідентифікатор від Gateway', () => {
    expect(normalizeCorrelationId('abc-12345678')).toBe('abc-12345678');
  });

  it.each([undefined, '', 'short', 'x'.repeat(65), 'bad id with spaces', "x'; DROP TABLE--", 42])(
    'замінює некоректне значення %p на новий UUID (захист від log injection)',
    (value) => {
      expect(normalizeCorrelationId(value)).toMatch(UUID);
    },
  );

  it('зберігає id в асинхронному контексті', async () => {
    const seen = await runWithCorrelationId('corr-12345678', async () => {
      await new Promise((resolve) => setImmediate(resolve));
      return getCorrelationId();
    });
    expect(seen).toBe('corr-12345678');
    expect(getCorrelationId()).toBeUndefined();
  });
});
