import { dictionary } from '@zxcvbn-ts/language-common';
import type { CommonPasswordPolicy } from '../../application/ports.js';

/**
 * Перевірка пароля за словником поширених паролів zxcvbn-ts (~49 000 записів,
 * NIST SP 800-63B, Розділ 2.4.2). Береться весь словник, а не лише топ-10 000:
 * серед 10 000 найчастіших паролів лише 25 мають довжину ≥ 12 символів,
 * тож з урахуванням мінімальної довжини такий список майже нічого не відсіював би.
 * Порівняння без урахування регістру.
 */
export class CommonPasswordList implements CommonPasswordPolicy {
  private readonly passwords: ReadonlySet<string>;

  constructor(source: readonly string[] = dictionary['passwords-common'] as string[]) {
    this.passwords = new Set(source.map((p) => p.toLowerCase()));
  }

  isCommon(plain: string): boolean {
    return this.passwords.has(plain.toLowerCase());
  }
}
