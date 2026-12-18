export const ROLES = ['STUDENT', 'AUTHOR', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

/** Користувач, отриманий з перевіреного access token (claims sub і role). */
export interface AuthUser {
  sub: string;
  role: Role;
}

/** Порт перевірки токена: у сервісах — JwksTokenVerifier, у тестах — заглушка. */
export interface TokenVerifier {
  verify(token: string): Promise<AuthUser>;
}
export const TOKEN_VERIFIER = Symbol('TOKEN_VERIFIER');
