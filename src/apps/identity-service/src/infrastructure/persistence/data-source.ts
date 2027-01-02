import { DataSource } from 'typeorm';
import { InitIdentitySchema1767312000000 } from './migrations/1767312000000-init-identity-schema.js';
import { RefreshTokenEntity, UserEntity } from './schemas.js';

/** Підключення до identity_db. Міграції виконуються під час старту сервісу. */
export function createIdentityDataSource(url: string): DataSource {
  return new DataSource({
    type: 'postgres',
    url,
    entities: [UserEntity, RefreshTokenEntity],
    migrations: [InitIdentitySchema1767312000000],
    migrationsTableName: 'typeorm_migrations',
    synchronize: false,
    logging: false,
    extra: { max: 10 },
  });
}
