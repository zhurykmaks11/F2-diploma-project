import { normalizeEmail } from '../domain/email.js';
import { CommonPasswordError } from '../domain/errors.js';
import { User } from '../domain/user.js';
import type { Clock, CommonPasswordPolicy, IdGenerator, PasswordHasher, UserRepository } from './ports.js';

export interface RegisterUserCommand {
  email: string;
  password: string;
  displayName: string;
}

/** API-REQ-01 / SRS-FUN-01: реєстрація облікового запису студента. */
export class RegisterUserUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly passwordPolicy: CommonPasswordPolicy,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(command: RegisterUserCommand): Promise<User> {
    if (this.passwordPolicy.isCommon(command.password)) throw new CommonPasswordError();

    const user = User.register({
      id: this.ids.next(),
      email: normalizeEmail(command.email),
      passwordHash: await this.hasher.hash(command.password),
      displayName: command.displayName,
      now: this.clock.now(),
    });
    // Унікальність e-mail гарантує БД (UNIQUE lower(email)), а не попередній SELECT:
    // так два паралельні запити не створять два облікові записи.
    await this.users.insert(user);
    return user;
  }
}
