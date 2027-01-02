import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

/** RegisterRequest (openapi.yaml): невідомі поля відхиляє ValidationPipe (SRS-NFR-SEC-06). */
export class RegisterRequestDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(12)
  @MaxLength(128)
  password!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  displayName!: string;
}

/** LoginRequest (openapi.yaml). */
export class LoginRequestDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export interface UserProfileDto {
  id: string;
  email: string;
  displayName: string;
  role: 'STUDENT' | 'AUTHOR' | 'ADMIN';
  createdAt: string;
}

export interface TokenResponseDto {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}
