export interface RefreshTokenProps {
  id: string;
  userId: string;
  /** SHA-256 (hex) відкритого токена; сам токен у БД не зберігається. */
  tokenHash: string;
  /** Ланцюжок ротації: усі токени, отримані з одного входу. */
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
}

export type RefreshTokenState = 'active' | 'expired' | 'revoked';

/** Refresh token (identity_db.refresh_tokens), SRS-FUN-03. */
export class RefreshToken {
  private constructor(private readonly props: RefreshTokenProps) {}

  static issue(input: {
    id: string;
    userId: string;
    tokenHash: string;
    familyId: string;
    now: Date;
    ttlMs: number;
  }): RefreshToken {
    return new RefreshToken({
      id: input.id,
      userId: input.userId,
      tokenHash: input.tokenHash,
      familyId: input.familyId,
      expiresAt: new Date(input.now.getTime() + input.ttlMs),
      revokedAt: null,
      createdAt: input.now,
    });
  }

  static restore(props: RefreshTokenProps): RefreshToken {
    return new RefreshToken({ ...props });
  }

  get id(): string {
    return this.props.id;
  }
  get userId(): string {
    return this.props.userId;
  }
  get familyId(): string {
    return this.props.familyId;
  }
  get tokenHash(): string {
    return this.props.tokenHash;
  }
  get expiresAt(): Date {
    return this.props.expiresAt;
  }

  /**
   * Відкликаний токен має пріоритет над простроченим: повторне використання
   * відкликаного токена — ознака викрадення, і на нього реагують анулюванням сім'ї.
   */
  stateAt(now: Date): RefreshTokenState {
    if (this.props.revokedAt !== null) return 'revoked';
    if (this.props.expiresAt.getTime() <= now.getTime()) return 'expired';
    return 'active';
  }

  toSnapshot(): Readonly<RefreshTokenProps> {
    return { ...this.props };
  }
}
