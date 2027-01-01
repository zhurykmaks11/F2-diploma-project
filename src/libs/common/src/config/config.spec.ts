import { z } from 'zod';
import { baseConfigSchema, loadConfig } from './config.js';

describe('loadConfig', () => {
  it('застосовує значення за замовчуванням і приводить типи', () => {
    expect(loadConfig(baseConfigSchema, { PORT: '3005' })).toEqual({
      NODE_ENV: 'development',
      PORT: 3005,
      LOG_LEVEL: 'info',
    });
  });

  it('зупиняє старт із переліком усіх помилок', () => {
    const schema = baseConfigSchema.extend({ DATABASE_URL: z.url() });
    expect(() => loadConfig(schema, { PORT: '99999' })).toThrow(/PORT: .*; DATABASE_URL: /);
  });
});
