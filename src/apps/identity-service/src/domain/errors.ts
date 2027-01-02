import { DomainError } from '@f2/common';

/** 409: обліковий запис з таким e-mail уже існує (API-REQ-01). */
export class EmailAlreadyRegisteredError extends DomainError {
  readonly kind = 'conflict';
  readonly code = 'EMAIL_ALREADY_REGISTERED';
  constructor() {
    super('An account with this e-mail already exists');
  }
}

/** 400: пароль входить до списку найпоширеніших (політика пароля, Розділ 2.4.2). */
export class CommonPasswordError extends DomainError {
  readonly kind = 'validation';
  readonly code = 'PASSWORD_TOO_COMMON';
  constructor() {
    super('Password is too common, choose a less predictable one');
  }
}

/**
 * 401: невірний e-mail або пароль, або обліковий запис тимчасово заблоковано.
 * Повідомлення однакове для всіх випадків, щоб не розкривати існування облікового запису.
 */
export class InvalidCredentialsError extends DomainError {
  readonly kind = 'unauthorized';
  readonly code = 'INVALID_CREDENTIALS';
  constructor() {
    super('Invalid e-mail or password');
  }
}

/** 401: refresh token відсутній, невідомий, прострочений або відкликаний (API-REQ-03). */
export class InvalidRefreshTokenError extends DomainError {
  readonly kind = 'unauthorized';
  readonly code = 'INVALID_REFRESH_TOKEN';
  constructor() {
    super('Refresh token is invalid or expired');
  }
}
