import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();

  beforeAll(() => service.onModuleInit());

  it('hashes with argon2id and verifies the right password only', async () => {
    const hash = await service.hash('correct horse battery');
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(await service.verify(hash, 'correct horse battery')).toBe(true);
    expect(await service.verify(hash, 'wrong')).toBe(false);
  });

  it('never accepts a password when there is no stored hash', async () => {
    expect(
      await service.verify(undefined, 'dummy-password-for-timing-safety'),
    ).toBe(false);
  });
});
