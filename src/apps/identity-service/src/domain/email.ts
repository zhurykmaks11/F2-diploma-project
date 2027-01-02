/**
 * Нормалізація e-mail: логін без урахування регістру (індекс UNIQUE (lower(email)), Розділ 2.7.1).
 * Формат перевіряється на вході (DTO), тут лише канонічна форма для збереження й пошуку.
 */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}
