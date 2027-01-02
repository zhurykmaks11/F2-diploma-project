/**
 * Базова доменна помилка. Домен не знає про HTTP: він задає лише вид помилки,
 * а GlobalExceptionFilter перетворює вид на код відповіді (Розділ 2.3.2).
 */
export type DomainErrorKind =
  'validation' | 'unauthorized' | 'not_found' | 'conflict' | 'forbidden' | 'unprocessable';

export abstract class DomainError extends Error {
  abstract readonly kind: DomainErrorKind;
  /** Машиночитний код, напр. ORDER_ALREADY_EXISTS. */
  abstract readonly code: string;

  constructor(
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export const domainErrorStatus: Record<DomainErrorKind, number> = {
  validation: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unprocessable: 422,
};
