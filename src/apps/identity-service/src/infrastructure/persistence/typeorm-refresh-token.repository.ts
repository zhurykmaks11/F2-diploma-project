import { type DataSource, IsNull, type Repository } from 'typeorm';
import type { RefreshTokenRepository } from '../../application/ports.js';
import { RefreshToken, type RefreshTokenProps } from '../../domain/refresh-token.js';
import { RefreshTokenEntity } from './schemas.js';

export class TypeOrmRefreshTokenRepository implements RefreshTokenRepository {
  private readonly repo: Repository<RefreshTokenProps>;

  constructor(private readonly dataSource: DataSource) {
    this.repo = dataSource.getRepository(RefreshTokenEntity);
  }

  async findByHash(tokenHash: string): Promise<RefreshToken | null> {
    const row = await this.repo.findOneBy({ tokenHash });
    return row ? RefreshToken.restore(row) : null;
  }

  async insert(token: RefreshToken): Promise<void> {
    await this.repo.insert({ ...token.toSnapshot() });
  }

  async rotate(oldTokenId: string, next: RefreshToken, now: Date): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(RefreshTokenEntity);
      // Умова revoked_at IS NULL робить відкликання атомарним: з двох паралельних
      // запитів з одним токеном лише один отримає affected = 1.
      const revoked = await repo.update({ id: oldTokenId, revokedAt: IsNull() }, { revokedAt: now });
      if ((revoked.affected ?? 0) !== 1) return false;
      await repo.insert({ ...next.toSnapshot() });
      return true;
    });
  }

  async revokeAllForUser(userId: string, now: Date): Promise<number> {
    const result = await this.repo.update({ userId, revokedAt: IsNull() }, { revokedAt: now });
    return result.affected ?? 0;
  }
}
