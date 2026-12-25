const COOKIE = 'router_password';
const MAX_AGE = 60 * 60 * 24 * 365;

export function readCookie(header: string | undefined, name: string): string {
  if (!header) return '';
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    if (trimmed.slice(0, eq) !== name) continue;
    try {
      return decodeURIComponent(trimmed.slice(eq + 1));
    } catch {
      return '';
    }
  }
  return '';
}

export function readPasswordCookie(header: string | undefined): string {
  return readCookie(header, COOKIE);
}

export function passwordForRequest(header: string | undefined, submitted = ''): string {
  if (submitted !== '') return submitted;
  return readPasswordCookie(header);
}

export function passwordCookieHeader(password: string): string {
  return `${COOKIE}=${encodeURIComponent(password)}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Strict`;
}

export function clearPasswordCookieHeader(): string {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict`;
}

export function cookieAttributes(header: string): Record<string, string> {
  const parts = header.split(';').map((part) => part.trim());
  const attrs: Record<string, string> = {};
  for (const part of parts.slice(1)) {
    const eq = part.indexOf('=');
    if (eq === -1) attrs[part.toLowerCase()] = '';
    else attrs[part.slice(0, eq).toLowerCase()] = part.slice(eq + 1);
  }
  return attrs;
}
