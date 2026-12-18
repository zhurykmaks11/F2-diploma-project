import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { AuthUser, Role } from './auth.types.js';

export const IS_PUBLIC = 'auth:isPublic';
export const ROLES_KEY = 'auth:roles';

/** Маршрут без автентифікації. За замовчуванням усі маршрути закриті (deny by default, 2.4.3). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Дозволені ролі для маршруту (RBAC). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Поточний користувач з JWT. Ідентифікатор береться лише з токена, не з тіла запиту (Mass Assignment, 2.4.4). */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<{ user?: AuthUser }>();
  if (!req.user) throw new Error('CurrentUser used on a public route');
  return req.user;
});
