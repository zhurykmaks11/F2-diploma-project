import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { Public } from '@f2/common';
import type { Request, Response } from 'express';
import { InvalidRefreshTokenError } from '../domain/errors.js';
import type { LoginUseCase } from '../application/login.use-case.js';
import type { RefreshTokensUseCase } from '../application/refresh-tokens.use-case.js';
import type { RegisterUserUseCase } from '../application/register-user.use-case.js';
import type { IssuedSession } from '../application/session-issuer.js';
import { LoginRequestDto, RegisterRequestDto, type TokenResponseDto, type UserProfileDto } from './dto.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie.js';
import { LOGIN_USE_CASE, REFRESH_TOKENS_USE_CASE, REGISTER_USER_USE_CASE } from './tokens.js';

/** API-REQ-01…03. Маршрути публічні: автентифікація — це їхня власна логіка. */
@Public()
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(REGISTER_USER_USE_CASE) private readonly registerUser: RegisterUserUseCase,
    @Inject(LOGIN_USE_CASE) private readonly login: LoginUseCase,
    @Inject(REFRESH_TOKENS_USE_CASE) private readonly refreshTokens: RefreshTokensUseCase,
  ) {}

  /** API-REQ-01: 201 + UserProfile. */
  @Post('register')
  @HttpCode(201)
  async register(@Body() dto: RegisterRequestDto): Promise<UserProfileDto> {
    const user = await this.registerUser.execute(dto);
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      createdAt: user.createdAt.toISOString(),
    };
  }

  /** API-REQ-02: access token у тілі, refresh token у cookie. */
  @Post('login')
  @HttpCode(200)
  async signIn(
    @Body() dto: LoginRequestDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<TokenResponseDto> {
    return this.respondWithSession(res, await this.login.execute(dto));
  }

  /** API-REQ-03: ротація; при будь-якій помилці cookie видаляється. */
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<TokenResponseDto> {
    try {
      const session = await this.refreshTokens.execute(readRefreshCookie(req.headers.cookie));
      return this.respondWithSession(res, session);
    } catch (error) {
      if (error instanceof InvalidRefreshTokenError) clearRefreshCookie(res);
      throw error;
    }
  }

  private respondWithSession(res: Response, session: IssuedSession): TokenResponseDto {
    setRefreshCookie(res, session.refreshToken, session.refreshTokenMaxAgeMs);
    res.setHeader('Cache-Control', 'no-store');
    return { accessToken: session.accessToken, tokenType: 'Bearer', expiresIn: session.expiresInSeconds };
  }
}
