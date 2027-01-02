import { type DynamicModule, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { createLoggerModule, JwtAuthGuard, MetricsController, RolesGuard, TOKEN_VERIFIER } from '@f2/common';
import type { DataSource } from 'typeorm';
import { AuthController } from './api/auth.controller.js';
import { HealthController } from './api/health.controller.js';
import { JwksController } from './api/jwks.controller.js';
import {
  DATA_SOURCE,
  JWT_KEY_STORE,
  LOGIN_USE_CASE,
  REFRESH_TOKENS_USE_CASE,
  REGISTER_USER_USE_CASE,
} from './api/tokens.js';
import { LoginUseCase } from './application/login.use-case.js';
import { RefreshTokensUseCase } from './application/refresh-tokens.use-case.js';
import { RegisterUserUseCase } from './application/register-user.use-case.js';
import { SessionIssuer } from './application/session-issuer.js';
import { type IdentityConfig, readPrivateKeyPem } from './config.js';
import { createIdentityDataSource } from './infrastructure/persistence/data-source.js';
import { TypeOrmRefreshTokenRepository } from './infrastructure/persistence/typeorm-refresh-token.repository.js';
import { TypeOrmUserRepository } from './infrastructure/persistence/typeorm-user.repository.js';
import { Argon2PasswordHasher } from './infrastructure/security/argon2-password-hasher.js';
import { CommonPasswordList } from './infrastructure/security/common-password-list.js';
import { JoseAccessTokenIssuer, JwtKeyStore } from './infrastructure/security/jwt-keys.js';
import { LocalTokenVerifier } from './infrastructure/security/local-token-verifier.js';
import { CryptoRefreshTokenGenerator } from './infrastructure/security/refresh-token-generator.js';
import { SystemClock, UuidV7Generator } from './infrastructure/system.js';

const CONFIG = Symbol('IdentityConfig');

/** Закриває пул з'єднань з identity_db під час зупинки сервісу. */
class DataSourceLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DATA_SOURCE) private readonly dataSource: DataSource) {}
  async onApplicationShutdown(): Promise<void> {
    if (this.dataSource.isInitialized) await this.dataSource.destroy();
  }
}

/**
 * Композиційний корінь Identity Service: тут і лише тут порти application/
 * з'єднуються з адаптерами infrastructure/ (Розділ 2.3.2).
 */
@Module({})
export class AppModule {
  static forRoot(config: IdentityConfig): DynamicModule {
    const ids = new UuidV7Generator();
    const clock = new SystemClock();
    const hasher = new Argon2PasswordHasher();
    const refreshGenerator = new CryptoRefreshTokenGenerator();
    const jwtSettings = {
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      accessTokenTtlSeconds: config.ACCESS_TOKEN_TTL_SECONDS,
    };

    return {
      module: AppModule,
      imports: [createLoggerModule('identity-service', config.LOG_LEVEL)],
      controllers: [AuthController, JwksController, HealthController, MetricsController],
      providers: [
        { provide: CONFIG, useValue: config },
        {
          provide: DATA_SOURCE,
          useFactory: async () => {
            const dataSource = createIdentityDataSource(config.DATABASE_URL);
            await dataSource.initialize();
            await dataSource.runMigrations({ transaction: 'each' });
            return dataSource;
          },
        },
        DataSourceLifecycle,
        {
          provide: JWT_KEY_STORE,
          useFactory: async () => {
            const pem = readPrivateKeyPem(config);
            if (pem) return JwtKeyStore.fromPem(pem);
            new Logger('JwtKeyStore').warn(
              'JWT_PRIVATE_KEY is not set: using an ephemeral key (tokens become invalid after restart)',
            );
            return JwtKeyStore.generateEphemeral();
          },
        },
        {
          provide: TOKEN_VERIFIER,
          inject: [JWT_KEY_STORE],
          useFactory: (keys: JwtKeyStore) => new LocalTokenVerifier(keys, jwtSettings),
        },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        {
          provide: SessionIssuer,
          inject: [JWT_KEY_STORE],
          useFactory: (keys: JwtKeyStore) =>
            new SessionIssuer(
              new JoseAccessTokenIssuer(keys, jwtSettings),
              refreshGenerator,
              ids,
              config.REFRESH_TOKEN_TTL_SECONDS * 1000,
            ),
        },
        {
          provide: TypeOrmUserRepository,
          inject: [DATA_SOURCE],
          useFactory: (ds: DataSource) => new TypeOrmUserRepository(ds),
        },
        {
          provide: TypeOrmRefreshTokenRepository,
          inject: [DATA_SOURCE],
          useFactory: (ds: DataSource) => new TypeOrmRefreshTokenRepository(ds),
        },
        {
          provide: REGISTER_USER_USE_CASE,
          inject: [TypeOrmUserRepository],
          useFactory: (users: TypeOrmUserRepository) =>
            new RegisterUserUseCase(users, hasher, new CommonPasswordList(), ids, clock),
        },
        {
          provide: LOGIN_USE_CASE,
          inject: [TypeOrmUserRepository, TypeOrmRefreshTokenRepository, SessionIssuer],
          useFactory: (
            users: TypeOrmUserRepository,
            tokens: TypeOrmRefreshTokenRepository,
            s: SessionIssuer,
          ) => new LoginUseCase(users, tokens, hasher, s, ids, clock),
        },
        {
          provide: REFRESH_TOKENS_USE_CASE,
          inject: [TypeOrmUserRepository, TypeOrmRefreshTokenRepository, SessionIssuer],
          useFactory: (
            users: TypeOrmUserRepository,
            tokens: TypeOrmRefreshTokenRepository,
            s: SessionIssuer,
          ) => new RefreshTokensUseCase(users, tokens, refreshGenerator, s, clock),
        },
      ],
    };
  }
}
