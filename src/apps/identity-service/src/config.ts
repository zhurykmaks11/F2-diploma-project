import { readFileSync } from 'node:fs';
import { baseConfigSchema, loadConfig } from '@f2/common';
import { z } from 'zod';

export const identityConfigSchema = baseConfigSchema
  .extend({
    DATABASE_URL: z.string().url(),
    JWT_ISSUER: z.string().min(1).default('f2-identity'),
    JWT_AUDIENCE: z.string().min(1).default('f2-platform'),
    /** Приватний ключ RSA у PKCS#8 PEM. Альтернатива — шлях до файлу (Docker secret). */
    JWT_PRIVATE_KEY: z.string().optional(),
    JWT_PRIVATE_KEY_FILE: z.string().optional(),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(604_800),
  })
  .refine((c) => c.NODE_ENV !== 'production' || c.JWT_PRIVATE_KEY || c.JWT_PRIVATE_KEY_FILE, {
    message: 'JWT_PRIVATE_KEY or JWT_PRIVATE_KEY_FILE is required in production',
    path: ['JWT_PRIVATE_KEY_FILE'],
  });

export type IdentityConfig = z.infer<typeof identityConfigSchema>;

export function loadIdentityConfig(env: Record<string, string | undefined> = process.env): IdentityConfig {
  return loadConfig(identityConfigSchema, env);
}

/** PEM ключа підпису або undefined, якщо ключ не задано (тоді в dev генерується тимчасовий). */
export function readPrivateKeyPem(config: IdentityConfig): string | undefined {
  if (config.JWT_PRIVATE_KEY) return config.JWT_PRIVATE_KEY.replace(/\\n/g, '\n');
  if (config.JWT_PRIVATE_KEY_FILE) return readFileSync(config.JWT_PRIVATE_KEY_FILE, 'utf8');
  return undefined;
}
