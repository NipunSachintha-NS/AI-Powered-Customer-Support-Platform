import { Injectable, OnModuleInit } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';

/** Argon2id password hashing (OWASP recommended). */
@Injectable()
export class PasswordService implements OnModuleInit {
  /** Compared against when the email doesn't exist, so both cases take the same time. */
  private dummyHash = '';

  async onModuleInit(): Promise<void> {
    this.dummyHash = await hash('dummy-password-for-timing-safety');
  }

  hash(password: string): Promise<string> {
    return hash(password);
  }

  /**
   * Always runs a full hash verification, even when no user was found,
   * so response time doesn't reveal which emails are registered.
   */
  async verify(
    passwordHash: string | undefined,
    password: string,
  ): Promise<boolean> {
    const ok = await verify(passwordHash ?? this.dummyHash, password);
    return passwordHash !== undefined && ok;
  }
}
