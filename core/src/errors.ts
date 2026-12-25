export type RouterErrorKind = 'auth' | 'temporary' | 'locked' | 'csrf' | 'other';

export class RouterError extends Error {
  kind: RouterErrorKind;
  constructor(message: string, kind: RouterErrorKind = 'other') {
    super(message);
    this.name = 'RouterError';
    this.kind = kind;
  }
}

export function isAuthFailure(error: unknown): boolean {
  return error instanceof RouterError && (error.kind === 'auth' || error.kind === 'locked');
}
