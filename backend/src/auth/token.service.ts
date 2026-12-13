import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import {
  AuditAction,
  AuditTargetType,
  type Prisma,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Env } from '../config/env.schema.js';
import type { JwtPayload, RequestMeta } from './auth.types.js';

export interface IssuedRefreshToken {
  token: string;
  expiresAt: Date;
}

/** Window in which a second use of the same token counts as a race, not theft. */
export const REUSE_GRACE_MS = 15_000;

/** Another request already rotated this token moments ago. The session stays valid. */
export class RefreshRaceException extends ConflictException {
  constructor() {
    super('Refresh token was just rotated by another request');
  }
}

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
  ) {}

  get accessTokenTtlSeconds(): number {
    return this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }

  /** Checks signature, issuer, audience and expiry. Throws if any is wrong. */
  async verifyAccessToken(
    token: string,
  ): Promise<{ userId: string; expiresAt: number }> {
    const payload = await this.jwt.verifyAsync<JwtPayload & { exp: number }>(
      token,
    );
    return { userId: payload.sub, expiresAt: payload.exp * 1000 };
  }

  signAccessToken(userId: string): Promise<string> {
    const payload: JwtPayload = { sub: userId };
    return this.jwt.signAsync(payload);
  }

  /** Starts a new session (token family) for the user. */
  issueRefreshToken(
    userId: string,
    meta: RequestMeta,
  ): Promise<IssuedRefreshToken> {
    return this.createRefreshToken(this.prisma, userId, meta, randomUUID());
  }

  /**
   * Refresh token rotation with reuse detection:
   * - a valid token is spent and replaced by a new one in the same family;
   * - a token that was already spent means someone else has a copy,
   *   so the whole family is revoked and the user must sign in again.
   *
   * Two requests carrying the same token within REUSE_GRACE_MS (two tabs, or
   * React StrictMode running an effect twice) are treated as a race, not theft:
   * the loser gets a 409 and the family stays valid.
   */
  async rotateRefreshToken(
    rawToken: string,
    meta: RequestMeta,
  ): Promise<{ userId: string } & IssuedRefreshToken> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawToken) },
    });
    if (!stored) throw new UnauthorizedException('Invalid refresh token');
    if (stored.revokedAt) {
      throw new UnauthorizedException('Refresh token revoked');
    }
    if (stored.usedAt) {
      if (Date.now() - stored.usedAt.getTime() < REUSE_GRACE_MS) {
        throw new RefreshRaceException();
      }
      await this.prisma.$transaction(async (tx) => {
        await this.revokeFamily(stored.familyId, tx);
        await this.recordReuse(tx, stored.userId);
      });
      throw new UnauthorizedException('Refresh token reuse detected');
    }
    if (stored.expiresAt <= new Date()) {
      throw new UnauthorizedException('Refresh token expired');
    }

    // Spend the old token and create the new one atomically.
    return this.prisma.$transaction(async (tx) => {
      // Conditional update: only one concurrent request can spend the token.
      const { count } = await tx.refreshToken.updateMany({
        where: { id: stored.id, usedAt: null, revokedAt: null },
        data: { usedAt: new Date() },
      });
      if (count === 0) throw new RefreshRaceException();

      // The family may have been revoked (logout / reuse) since we read it.
      const revoked = await tx.refreshToken.count({
        where: { familyId: stored.familyId, revokedAt: { not: null } },
      });
      if (revoked > 0) {
        throw new UnauthorizedException('Refresh token revoked');
      }

      const next = await this.createRefreshToken(
        tx,
        stored.userId,
        meta,
        stored.familyId,
      );
      return { userId: stored.userId, ...next };
    });
  }

  /** Signs out the session the token belongs to. Unknown tokens are ignored. */
  async revokeRefreshToken(rawToken: string): Promise<void> {
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: sha256(rawToken) },
      select: { familyId: true },
    });
    if (stored) await this.revokeFamily(stored.familyId);
  }

  /**
   * Creates an opaque random refresh token. Only its SHA-256 hash is stored,
   * so a database leak doesn't leak usable tokens.
   */
  private async createRefreshToken(
    db: Pick<PrismaService, 'refreshToken'>,
    userId: string,
    meta: RequestMeta,
    familyId: string,
  ): Promise<IssuedRefreshToken> {
    const token = randomBytes(32).toString('base64url');
    const ttlDays = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await db.refreshToken.create({
      data: {
        tokenHash: sha256(token),
        familyId,
        userId,
        expiresAt,
        userAgent: meta.userAgent?.slice(0, 512),
        ipAddress: meta.ipAddress,
      },
    });
    return { token, expiresAt };
  }

  /** Signs a user out everywhere (deactivation, password change). */
  async revokeAllForUser(
    userId: string,
    db: Pick<PrismaService, 'refreshToken'> = this.prisma,
  ): Promise<void> {
    await db.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Tells admins: someone may have copied this user's session. */
  private async recordReuse(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<void> {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, organizationId: true },
    });
    if (!user) return;
    await this.audit.record(tx, {
      organizationId: user.organizationId,
      actor: null,
      action: AuditAction.SESSION_REUSE_DETECTED,
      target: { type: AuditTargetType.USER, id: user.id, label: user.email },
    });
  }

  private async revokeFamily(
    familyId: string,
    db: Pick<PrismaService, 'refreshToken'> = this.prisma,
  ): Promise<void> {
    await db.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
