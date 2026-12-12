import { Role } from '../generated/prisma/client.js';

/** Everyone who works for the organization, as opposed to its customers. */
export const STAFF_ROLES = [Role.ADMIN, Role.MANAGER, Role.AGENT] as const;

/** Roles that manage teams and assign work to others. */
export const MANAGER_ROLES = [Role.ADMIN, Role.MANAGER] as const;

export const isStaff = (role: Role): boolean =>
  (STAFF_ROLES as readonly Role[]).includes(role);

export const isManager = (role: Role): boolean =>
  (MANAGER_ROLES as readonly Role[]).includes(role);
