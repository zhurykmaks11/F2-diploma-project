import { normalizeEmail } from '../domain/email.js';
import { InvalidCredentialsError } from '../domain/errors.js';
import type { User } from '../domain/user.js';
import type { Clock, IdGenerator, PasswordHasher, RefreshTokenRepository, UserRepository } from './ports.js';
import type { IssuedSession, SessionIssuer } from './session-issuer.js';

export interface LoginCommand {
  email: string;
  password: string;
}

const MAX_OPTIMISTIC_RETRIES = 3;

/**
 * API-REQ-02 / SRS-FUN-02: вхід і видача пари токенів.
 * Невірний e-mail, невірний пароль і тимчасове блокування дають однакову помилку 401.
 */
export class LoginUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly refreshTokens: RefreshTokenRepository,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionIssuer,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(command: LoginCommand): Promise<IssuedSession> {
    const now = this.clock.now();
    const user = await this.users.findByEmail(normalizeEmail(command.email));
    if (!user) {
      await this.hasher.verifyDummy(command.password);
      throw new InvalidCredentialsError();
    }

    // Пароль перевіряється й для заблокованого запису: час відповіді однаковий,
    // а підібраний під час блокування пароль однаково не дає входу.
    const passwordOk = await this.hasher.verify(user.passwordHash, command.password);
    if (!user.canAttemptLogin(now)) throw new InvalidCredentialsError();

    if (!passwordOk) {
      await this.recordFailure(user, now);
      throw new InvalidCredentialsError();
    }

    if (user.recordSuccessfulLogin(now)) {
      // Конфлікт версій тут не критичний: наступний вхід знову скине лічильник.
      await this.users.updateIfVersionMatches(user);
    }

    const { session, refreshToken } = await this.sessions.issue(user, this.ids.next(), now);
    await this.refreshTokens.insert(refreshToken);
    return session;
  }

  /** Паралельні невдалі спроби не повинні губити інкремент лічильника (оптимістичне блокування). */
  private async recordFailure(initial: User, now: Date): Promise<void> {
    let user: User | null = initial;
    for (let attempt = 0; attempt < MAX_OPTIMISTIC_RETRIES && user; attempt++) {
      user.recordFailedLogin(now);
      if (await this.users.updateIfVersionMatches(user)) return;
      user = await this.users.findById(initial.id);
    }
  }
}
