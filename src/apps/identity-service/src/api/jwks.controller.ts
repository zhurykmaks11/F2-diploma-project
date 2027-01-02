import { Controller, Get, Header, Inject } from '@nestjs/common';
import { Public } from '@f2/common';
import type { JwtKeyStore } from '../infrastructure/security/jwt-keys.js';
import { JWT_KEY_STORE } from './tokens.js';

/** Публічні ключі для перевірки access token іншими сервісами (SRS-NFR-SEC-02). */
@Public()
@Controller('.well-known')
export class JwksController {
  constructor(@Inject(JWT_KEY_STORE) private readonly keys: JwtKeyStore) {}

  @Get('jwks.json')
  @Header('Cache-Control', 'public, max-age=600')
  jwks() {
    return this.keys.jwks();
  }
}
