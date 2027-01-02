import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Схема identity_db (Розділ 2.7.1) і план індексів (2.7.6). */
export class InitIdentitySchema1767312000000 implements MigrationInterface {
  name = 'InitIdentitySchema1767312000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TYPE user_role AS ENUM ('STUDENT', 'AUTHOR', 'ADMIN')`);
    await q.query(`CREATE TYPE user_status AS ENUM ('ACTIVE', 'BLOCKED', 'ANONYMIZED')`);
    await q.query(`
      CREATE TABLE users (
        id                    uuid         PRIMARY KEY,
        email                 varchar(254) NOT NULL,
        password_hash         varchar(255) NOT NULL,
        display_name          varchar(100) NOT NULL,
        role                  user_role    NOT NULL DEFAULT 'STUDENT',
        status                user_status  NOT NULL DEFAULT 'ACTIVE',
        failed_login_attempts smallint     NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
        first_failed_login_at timestamptz  NULL,
        locked_until          timestamptz  NULL,
        created_at            timestamptz  NOT NULL DEFAULT now(),
        updated_at            timestamptz  NOT NULL DEFAULT now(),
        anonymized_at         timestamptz  NULL,
        version               int          NOT NULL DEFAULT 0
      )`);
    await q.query(`CREATE UNIQUE INDEX ux_users_email_lower ON users (lower(email))`);
    await q.query(`
      CREATE TABLE refresh_tokens (
        id          uuid        PRIMARY KEY,
        user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        token_hash  char(64)    NOT NULL,
        family_id   uuid        NOT NULL,
        expires_at  timestamptz NOT NULL,
        revoked_at  timestamptz NULL,
        created_at  timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX ux_refresh_tokens_hash ON refresh_tokens (token_hash)`);
    await q.query(`CREATE INDEX ix_refresh_tokens_family ON refresh_tokens (family_id)`);
    await q.query(
      `CREATE INDEX ix_refresh_tokens_user_active ON refresh_tokens (user_id) WHERE revoked_at IS NULL`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE refresh_tokens`);
    await q.query(`DROP TABLE users`);
    await q.query(`DROP TYPE user_status`);
    await q.query(`DROP TYPE user_role`);
  }
}
