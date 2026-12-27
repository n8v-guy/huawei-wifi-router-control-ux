import { randomBytes, timingSafeEqual } from 'node:crypto';

export function holdsVerificationAfterLogin(submittedPassword: string): boolean {
  return submittedPassword !== '';
}

export class UnlockSession {
  private token = '';

  unlock(): string {
    this.token = randomBytes(32).toString('base64url');
    return this.token;
  }

  lock(): void {
    this.token = '';
  }

  allows(presented: string): boolean {
    if (this.token === '' || presented === '') return false;
    const expected = Buffer.from(this.token);
    const actual = Buffer.from(presented);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}
