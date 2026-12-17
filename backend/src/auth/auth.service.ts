import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  AuditAction,
  AuditTargetType,
  Prisma,
  Role,
} from '../generated/prisma/client.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PasswordService } from './password.service.js';
import type { GoogleIdentity } from './google.service.js';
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

const userTarget = (user: { id: string; email: string }) => ({
  type: AuditTargetType.USER,
  id: user.id,
  label: user.email,
});

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  /** Signs up a new company: creates the organization and its first ADMIN user. */
  async register(input: RegisterInput, meta: RequestMeta): Promise<AuthResult> {
    const passwordHash = await this.passwords.hash(input.password);

    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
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
        await this.audit.record(tx, {
          organizationId: user.organizationId,
          actor: user,
          action: AuditAction.ORGANIZATION_CREATED,
          target: {
            type: AuditTargetType.ORGANIZATION,
            id: user.organizationId,
            label: input.organizationName,
          },
        });
        return user;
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
      // Not awaited: the extra write would make a known email answer slower
      // than an unknown one, and tell an attacker which accounts exist
      if (user) this.recordFailedLogin(user, valid ? 'inactive' : 'password');
      throw new UnauthorizedException('Invalid email or password');
    }

    const { passwordHash: _passwordHash, ...authUser } = user;
    await this.audit.record(this.prisma, {
      organizationId: user.organizationId,
      actor: user,
      action: AuditAction.LOGIN_SUCCEEDED,
      target: userTarget(user),
    });
    return this.createSession(authUser, meta);
  }

  /**
   * Signs in a customer whose identity Google vouched for. It never creates an
   * account: staff decide who their customers are. Staff accounts can do far
   * more damage, so those keep using their password.
   *
   * The messages can be specific, unlike login()'s: the caller has proved that
   * the address is theirs.
   */
  async loginWithGoogle(
    { googleId, email }: GoogleIdentity,
    meta: RequestMeta,
  ): Promise<AuthResult> {
    const select = { ...authUserSelect, googleId: true } as const;
    // By Google id first, so a customer who changes their Google email gets in
    const user =
      (await this.prisma.user.findUnique({ where: { googleId }, select })) ??
      (await this.prisma.user.findUnique({ where: { email }, select }));

    if (!user) {
      throw new ForbiddenException(
        `No account uses ${email}. Ask the company that supports you to add you as a customer.`,
      );
    }
    if (!user.isActive) {
      this.recordFailedLogin(user, 'inactive');
      throw new ForbiddenException('This account is deactivated');
    }
    if (user.role !== Role.CUSTOMER) {
      this.recordFailedLogin(user, 'google-staff');
      throw new ForbiddenException(
        'Google sign-in is for customers. Sign in with your email and password.',
      );
    }

    const { googleId: linkedId, ...authUser } = user;
    // Link on first use. Only if still unlinked: the address may have a new
    // owner at Google, who must not get the old owner's tickets
    const linked =
      linkedId === googleId ||
      (
        await this.prisma.user.updateMany({
          where: { id: user.id, OR: [{ googleId: null }, { googleId }] },
          data: { googleId },
        })
      ).count === 1;
    if (!linked) {
      this.recordFailedLogin(user, 'google-mismatch');
      throw new ForbiddenException(
        'This account is linked to a different Google account. Sign in with your email and password.',
      );
    }

    await this.audit.record(this.prisma, {
      organizationId: user.organizationId,
      actor: user,
      action: AuditAction.LOGIN_SUCCEEDED,
      target: userTarget(user),
      metadata: { method: 'google' },
    });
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

  private recordFailedLogin(
    user: AuthUser,
    reason: 'password' | 'inactive' | 'google-staff' | 'google-mismatch',
  ): void {
    this.audit
      .record(this.prisma, {
        organizationId: user.organizationId,
        actor: null,
        action: AuditAction.LOGIN_FAILED,
        target: userTarget(user),
        metadata: { reason },
      })
      .catch((error: unknown) =>
        this.logger.warn(`Could not record a failed sign-in: ${String(error)}`),
      );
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
