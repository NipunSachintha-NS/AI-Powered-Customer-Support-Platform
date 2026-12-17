import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { AuthThrottle } from '../rate-limit/auth-throttle.js';
import type { Env } from '../config/env.schema.js';
import {
  googleLoginSchema,
  loginSchema,
  registerSchema,
  type GoogleLoginInput,
  type LoginInput,
  type RegisterInput,
} from './auth.schemas.js';
import { AuthService, type AuthResult } from './auth.service.js';
import type { AuthUser, RequestMeta } from './auth.types.js';
import { GoogleService } from './google.service.js';

export const REFRESH_COOKIE = 'refresh_token';

/**
 * The access token is returned in the body (the client keeps it in memory).
 * The refresh token lives in an httpOnly cookie, out of reach of JavaScript (XSS),
 * scoped to /api/auth and SameSite=Lax (blocks cross-site POSTs, i.e. CSRF).
 */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly google: GoogleService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Public()
  @AuthThrottle()
  @Post('register')
  async register(
    @Body({ schema: registerSchema }) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(res, await this.auth.register(body, this.meta(req)));
  }

  @Public()
  @AuthThrottle()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body({ schema: loginSchema }) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(res, await this.auth.login(body, this.meta(req)));
  }

  /** Tells the sign-in page whether to show Google's button. */
  @Public()
  @Get('google')
  googleSettings(): { clientId: string | null } {
    return { clientId: this.google.clientId };
  }

  @Public()
  @AuthThrottle()
  @Post('google')
  @HttpCode(HttpStatus.OK)
  async googleLogin(
    @Body({ schema: googleLoginSchema }) body: GoogleLoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const identity = await this.google.verify(body.credential);
    return this.respond(
      res,
      await this.auth.loginWithGoogle(identity, this.meta(req)),
    );
  }

  // Not under AuthThrottle: a 256-bit random token can't be guessed, and the
  // frontend refreshes on every page load. The global limit still applies.
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const token = this.readRefreshCookie(req);
    if (!token) throw new UnauthorizedException('Missing refresh token');
    try {
      return this.respond(res, await this.auth.refresh(token, this.meta(req)));
    } catch (error) {
      // Only a dead token signs the user out; a 409 race or a 500 keeps the cookie
      if (error instanceof UnauthorizedException) {
        res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
      }
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const token = this.readRefreshCookie(req);
    if (token) await this.auth.logout(token);
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser): AuthUser {
    return user;
  }

  private respond(res: Response, result: AuthResult) {
    res.cookie(REFRESH_COOKIE, result.refreshToken.token, {
      ...this.cookieOptions(),
      expires: result.refreshToken.expiresAt,
    });
    return {
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      user: result.user,
    };
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      sameSite: 'lax',
      path: '/api/auth',
    };
  }

  private readRefreshCookie(req: Request): string | undefined {
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const value = cookies?.[REFRESH_COOKIE];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  private meta(req: Request): RequestMeta {
    return { userAgent: req.headers['user-agent'], ipAddress: req.ip };
  }
}
