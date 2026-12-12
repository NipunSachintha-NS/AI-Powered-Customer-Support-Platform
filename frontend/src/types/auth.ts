export type Role = "ADMIN" | "MANAGER" | "AGENT" | "CUSTOMER"

export interface User {
  id: string
  email: string
  firstName: string
  lastName: string
  role: Role
  organizationId: string
}

export interface AuthResponse {
  accessToken: string
  expiresIn: number
  user: User
}
