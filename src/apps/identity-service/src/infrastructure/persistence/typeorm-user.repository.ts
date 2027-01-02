import type { DataSource, Repository } from 'typeorm';
import type { UserRepository } from '../../application/ports.js';
import { EmailAlreadyRegisteredError } from '../../domain/errors.js';
import { User, type UserProps } from '../../domain/user.js';
import { UserEntity } from './schemas.js';

const UNIQUE_VIOLATION = '23505';

export class TypeOrmUserRepository implements UserRepository {
  private readonly repo: Repository<UserProps>;

  constructor(dataSource: DataSource) {
    this.repo = dataSource.getRepository(UserEntity);
  }

  async findByEmail(email: string): Promise<User | null> {
    const row = await this.repo
      .createQueryBuilder('u')
      .where('lower(u.email) = lower(:email)', { email })
      .getOne();
    return row ? User.restore(row) : null;
  }

  async findById(id: string): Promise<User | null> {
    const row = await this.repo.findOneBy({ id });
    return row ? User.restore(row) : null;
  }

  async insert(user: User): Promise<void> {
    try {
      await this.repo.insert({ ...user.toSnapshot() });
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) throw new EmailAlreadyRegisteredError();
      throw error;
    }
  }

  async updateIfVersionMatches(user: User): Promise<boolean> {
    const { id, version, createdAt: _createdAt, ...changes } = user.toSnapshot();
    const result = await this.repo
      .createQueryBuilder()
      .update()
      .set({ ...changes, version: version + 1 })
      .where('id = :id AND version = :version', { id, version })
      .execute();
    return (result.affected ?? 0) === 1;
  }
}
