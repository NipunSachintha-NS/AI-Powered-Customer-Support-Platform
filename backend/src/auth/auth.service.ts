import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Prisma, Role } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';
import { TokenService, type IssuedRefreshToken } from './token.service.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';
import {
  authUserSelect,
  type AuthUser,
  type RequestMeta,
} from './auth.types.js';

export interface AuthResult {
  accessToken: string;
  expiresIn: number;
  user: AuthUser;
  refreshToken: IssuedRefreshToken;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
  ) {}

  /** Signs up a new company: creates the organization and its first ADMIN user. */
  async register(input: RegisterInput, meta: RequestMeta): Promise<AuthResult> {
    const passwordHash = await this.passwords.hash(input.password);

    try {
      const user = await this.prisma.user.create({
        data: {
          email: input.email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          role: Role.ADMIN,
          organization: {
            create: {
              name: input.organizationName,
              slug: this.slugify(input.organizationName),
            },
          },
        },
        select: authUserSelect,
      });
      return this.createSession(user, meta);
    } catch (error) {
      // Rely on the unique index instead of "check then insert", which races
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002' &&
        (await this.emailExists(input.email))
      ) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }
  }

  async login(input: LoginInput, meta: RequestMeta): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { ...authUserSelect, passwordHash: true },
    });

    // Verify before deciding, so unknown emails take as long as wrong passwords
    const valid = await this.passwords.verify(
      user?.passwordHash,
      input.password,
    );
    if (!user || !valid || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const { passwordHash: _passwordHash, ...authUser } = user;
    return this.createSession(authUser, meta);
  }

  async refresh(rawToken: string, meta: RequestMeta): Promise<AuthResult> {
    const rotated = await this.tokens.rotateRefreshToken(rawToken, meta);
    const user = await this.prisma.user.findUnique({
      where: { id: rotated.userId },
      select: authUserSelect,
    });
    if (!user || !user.isActive) {
      await this.tokens.revokeRefreshToken(rotated.token);
      throw new UnauthorizedException('Account is not active');
    }

    return {
      accessToken: await this.tokens.signAccessToken(user.id),
      expiresIn: this.tokens.accessTokenTtlSeconds,
      user: this.toAuthUser(user),
      refreshToken: { token: rotated.token, expiresAt: rotated.expiresAt },
    };
  }

  logout(rawToken: string): Promise<void> {
    return this.tokens.revokeRefreshToken(rawToken);
  }

  private async createSession(
    user: AuthUser & { isActive: boolean },
    meta: RequestMeta,
  ): Promise<AuthResult> {
    const [accessToken, refreshToken] = await Promise.all([
      this.tokens.signAccessToken(user.id),
      this.tokens.issueRefreshToken(user.id, meta),
    ]);
    return {
      accessToken,
      expiresIn: this.tokens.accessTokenTtlSeconds,
      user: this.toAuthUser(user),
      refreshToken,
    };
  }

  private toAuthUser(user: AuthUser & { isActive?: boolean }): AuthUser {
    const { isActive: _isActive, ...authUser } = user;
    return authUser;
  }

  private async emailExists(email: string): Promise<boolean> {
    const count = await this.prisma.user.count({ where: { email } });
    return count > 0;
  }

  /** "Acme Corp!" -> "acme-corp-3f9a1c" (random suffix avoids collisions) */
  private slugify(name: string): string {
    const base = name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    return `${base || 'org'}-${randomBytes(3).toString('hex')}`;
  }
}
