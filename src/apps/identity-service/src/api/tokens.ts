/** DI-токени use cases (класи application/ не залежать від Nest). */
export const REGISTER_USER_USE_CASE = Symbol('RegisterUserUseCase');
export const LOGIN_USE_CASE = Symbol('LoginUseCase');
export const REFRESH_TOKENS_USE_CASE = Symbol('RefreshTokensUseCase');
export const JWT_KEY_STORE = Symbol('JwtKeyStore');
export const DATA_SOURCE = Symbol('DataSource');
