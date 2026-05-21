import { describe, it, expect } from 'vitest';
import bcrypt from 'bcrypt';
import { hashPassword } from './auth';

describe('auth.hashPassword', () => {
  it('produces a verifiable bcrypt hash', async () => {
    const hash = await hashPassword('hunter2');
    expect(hash).toMatch(/^\$2[aby]\$/);
    expect(await bcrypt.compare('hunter2', hash)).toBe(true);
    expect(await bcrypt.compare('wrong', hash)).toBe(false);
  });

  it('produces different salts each call', async () => {
    const a = await hashPassword('same-password');
    const b = await hashPassword('same-password');
    expect(a).not.toBe(b);
    expect(await bcrypt.compare('same-password', a)).toBe(true);
    expect(await bcrypt.compare('same-password', b)).toBe(true);
  });
});
