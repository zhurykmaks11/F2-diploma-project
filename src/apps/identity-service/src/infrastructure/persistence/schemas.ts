import { EntitySchema } from 'typeorm';
import type { RefreshTokenProps } from '../../domain/refresh-token.js';
import type { UserProps } from '../../domain/user.js';

/** TypeORM-схеми без декораторів: домен не залежить від ORM (Розділ 2.3.2). */
export const UserEntity = new EntitySchema<UserProps>({
  name: 'User',
  tableName: 'users',
  columns: {
    id: { type: 'uuid', primary: true },
    email: { type: 'varchar', length: 254 },
    passwordHash: { name: 'password_hash', type: 'varchar', length: 255 },
    displayName: { name: 'display_name', type: 'varchar', length: 100 },
    role: { type: 'enum', enum: ['STUDENT', 'AUTHOR', 'ADMIN'], enumName: 'user_role' },
    status: { type: 'enum', enum: ['ACTIVE', 'BLOCKED', 'ANONYMIZED'], enumName: 'user_status' },
    failedLoginAttempts: { name: 'failed_login_attempts', type: 'smallint' },
    firstFailedLoginAt: { name: 'first_failed_login_at', type: 'timestamptz', nullable: true },
    lockedUntil: { name: 'locked_until', type: 'timestamptz', nullable: true },
    createdAt: { name: 'created_at', type: 'timestamptz' },
    updatedAt: { name: 'updated_at', type: 'timestamptz' },
    anonymizedAt: { name: 'anonymized_at', type: 'timestamptz', nullable: true },
    version: { type: 'int' },
  },
});

export const RefreshTokenEntity = new EntitySchema<RefreshTokenProps>({
  name: 'RefreshToken',
  tableName: 'refresh_tokens',
  columns: {
    id: { type: 'uuid', primary: true },
    userId: { name: 'user_id', type: 'uuid' },
    tokenHash: { name: 'token_hash', type: 'char', length: 64 },
    familyId: { name: 'family_id', type: 'uuid' },
    expiresAt: { name: 'expires_at', type: 'timestamptz' },
    revokedAt: { name: 'revoked_at', type: 'timestamptz', nullable: true },
    createdAt: { name: 'created_at', type: 'timestamptz' },
  },
});
