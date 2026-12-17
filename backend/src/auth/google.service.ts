import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import { z } from 'zod';
import type { Env } from '../config/env.schema.js';

/** What we use of a Google ID token, once its signature is checked. */
const claimsSchema = z.object({
  // Google's permanent id for the account; the email can change, this can't
  sub: z.string().min(1).max(255),
  email: z.email().toLowerCase(),
  // Otherwise anyone could type someone else's address into a Google account
  email_verified: z.literal(true),
});

export interface GoogleIdentity {
  googleId: string;
  email: string;
}

/** Google's public keys. A provider, so tests can sign with their own key. */
@Injectable()
export class GoogleKeys {
  readonly get: JWTVerifyGetKey = createRemoteJWKSet(
    new URL('https://www.googleapis.com/oauth2/v3/certs'),
  );
}

/** Checks the ID tokens that the "Continue with Google" button hands over. */
@Injectable()
export class GoogleService {
  private readonly logger = new Logger(GoogleService.name);
  /** null: Google sign-in is off. Public: the browser needs it for the button. */
  readonly clientId: string | null;

  constructor(
    config: ConfigService<Env, true>,
    private readonly keys: GoogleKeys,
  ) {
    this.clientId = config.get('GOOGLE_CLIENT_ID', { infer: true }) ?? null;
  }

  async verify(credential: string): Promise<GoogleIdentity> {
    if (!this.clientId) {
      throw new ServiceUnavailableException('Google sign-in is not set up');
    }

    const claims = claimsSchema.safeParse(
      await this.checkSignature(credential, this.clientId),
    );
    if (!claims.success) throw this.rejected();
    return { googleId: claims.data.sub, email: claims.data.email };
  }

  private async checkSignature(
    credential: string,
    audience: string,
  ): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(credential, this.keys.get, {
        algorithms: ['RS256'],
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        // A token made for another website must not sign anyone in here
        audience,
        requiredClaims: ['exp'],
      });
      return payload;
    } catch (error) {
      if (isBadToken(error)) throw this.rejected();
      // Google's keys couldn't be loaded: not the user's fault
      this.logger.error(`Could not check a Google token: ${String(error)}`);
      throw new ServiceUnavailableException(
        'Google sign-in is not available right now. Please try again.',
      );
    }
  }

  private rejected() {
    return new UnauthorizedException(
      'Google sign-in failed. Please try again.',
    );
  }
}

const isBadToken = (error: unknown): boolean =>
  error instanceof errors.JWTClaimValidationFailed ||
  error instanceof errors.JWTExpired ||
  error instanceof errors.JWTInvalid ||
  error instanceof errors.JWSInvalid ||
  error instanceof errors.JWSSignatureVerificationFailed ||
  error instanceof errors.JOSEAlgNotAllowed ||
  error instanceof errors.JWKSNoMatchingKey ||
  error instanceof errors.JOSENotSupported;
