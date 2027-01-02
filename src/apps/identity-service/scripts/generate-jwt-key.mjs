// Генерує ключ підпису access token (RSA 2048, PKCS#8 PEM) для Docker secret.
// Кросплатформно, без openssl: pnpm --filter @f2/identity-service keygen
/* eslint-disable no-console -- CLI-скрипт, вивід у консоль навмисний */
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const target = resolve(dirname(fileURLToPath(import.meta.url)), '../../../infra/secrets/jwt-private.pem');
if (existsSync(target) && !process.argv.includes('--force')) {
  console.log(`Key already exists: ${target} (use --force to replace)`);
  process.exit(0);
}
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
mkdirSync(dirname(target), { recursive: true });
// 0644: файл монтується в контейнер як Docker secret і читається користувачем node (не root).
// Каталог src/infra/secrets/ у .gitignore; ключ — лише для локального середовища.
writeFileSync(target, privateKey.export({ type: 'pkcs8', format: 'pem' }));
chmodSync(target, 0o644);
console.log(`JWT signing key written to ${target}`);
