import type { Role } from '@f2/common';

export type UserStatus = 'ACTIVE' | 'BLOCKED' | 'ANONYMIZED';

/** Політика захисту від перебору паролів (Розділ 2.4.2, API-REQ-02). */
export const LOGIN_LOCKOUT = {
  maxFailedAttempts: 10,
  windowMs: 15 * 60 * 1000,
  lockMs: 15 * 60 * 1000,
} as const;

export interface UserProps {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: Role;
  status: UserStatus;
  failedLoginAttempts: number;
  firstFailedLoginAt: Date | null;
  lockedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
  anonymizedAt: Date | null;
  version: number;
}

/**
 * Агрегат «Користувач» (identity_db.users). Чистий TypeScript без фреймворків:
 * інваріанти входу й блокування перевіряються тут, а не в контролері чи SQL.
 */
export class User {
  private constructor(private props: UserProps) {}

  /** SRS-FUN-01: новий обліковий запис завжди отримує роль STUDENT. */
  static register(input: {
    id: string;
    email: string;
    passwordHash: string;
    displayName: string;
    now: Date;
  }): User {
    return new User({
      id: input.id,
      email: input.email,
      passwordHash: input.passwordHash,
      displayName: input.displayName.trim(),
      role: 'STUDENT',
      status: 'ACTIVE',
      failedLoginAttempts: 0,
      firstFailedLoginAt: null,
      lockedUntil: null,
      createdAt: input.now,
      updatedAt: input.now,
      anonymizedAt: null,
      version: 0,
    });
  }

  static restore(props: UserProps): User {
    return new User({ ...props });
  }

  get id(): string {
    return this.props.id;
  }
  get email(): string {
    return this.props.email;
  }
  get passwordHash(): string {
    return this.props.passwordHash;
  }
  get displayName(): string {
    return this.props.displayName;
  }
  get role(): Role {
    return this.props.role;
  }
  get status(): UserStatus {
    return this.props.status;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get version(): number {
    return this.props.version;
  }

  /** Вхід можливий лише для активного й не заблокованого тимчасово облікового запису. */
  canAttemptLogin(now: Date): boolean {
    return this.props.status === 'ACTIVE' && !this.isLocked(now);
  }

  isLocked(now: Date): boolean {
    return this.props.lockedUntil !== null && this.props.lockedUntil.getTime() > now.getTime();
  }

  /**
   * Невдала спроба входу: лічильник у ковзному вікні 15 хв; на 10-й спробі
   * обліковий запис блокується на 15 хв, а лічильник обнуляється.
   */
  recordFailedLogin(now: Date): void {
    const first = this.props.firstFailedLoginAt;
    const windowExpired = first === null || now.getTime() - first.getTime() > LOGIN_LOCKOUT.windowMs;
    if (windowExpired) {
      this.props.firstFailedLoginAt = now;
      this.props.failedLoginAttempts = 1;
    } else {
      this.props.failedLoginAttempts += 1;
    }

    if (this.props.failedLoginAttempts >= LOGIN_LOCKOUT.maxFailedAttempts) {
      this.props.lockedUntil = new Date(now.getTime() + LOGIN_LOCKOUT.lockMs);
      this.props.failedLoginAttempts = 0;
      this.props.firstFailedLoginAt = null;
    }
    this.props.updatedAt = now;
  }

  /** Успішний вхід скидає лічильник невдалих спроб. Повертає true, якщо стан змінився. */
  recordSuccessfulLogin(now: Date): boolean {
    const dirty =
      this.props.failedLoginAttempts !== 0 ||
      this.props.firstFailedLoginAt !== null ||
      this.props.lockedUntil !== null;
    if (!dirty) return false;
    this.props.failedLoginAttempts = 0;
    this.props.firstFailedLoginAt = null;
    this.props.lockedUntil = null;
    this.props.updatedAt = now;
    return true;
  }

  toSnapshot(): Readonly<UserProps> {
    return { ...this.props };
  }
}
