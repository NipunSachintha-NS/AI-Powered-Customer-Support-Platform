import type { Request } from 'express';
import type { Role } from '../generated/prisma/client.js';

/** Claims inside the access token. Roles are NOT trusted from the token: the guard reloads the user. */
export interface JwtPayload {
  sub: string;
}

/** The user attached to every authenticated request. */
export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  organizationId: string;
}

export type AuthenticatedRequest = Request & { user: AuthUser };

/** Fields selected whenever a user is loaded for authentication. */
export const authUserSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  role: true,
  organizationId: true,
  isActive: true,
} as const;

export interface RequestMeta {
  userAgent?: string;
  ipAddress?: string;
}
