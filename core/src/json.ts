import { RouterError } from './errors.ts';

export function parseJson(text: string, invalidMessage: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new RouterError(invalidMessage);
  }
}

export function parseJsonObject(text: string, invalidMessage: string): Record<string, unknown> {
  const parsed = parseJson(text, invalidMessage);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new RouterError(invalidMessage);
  }
  return parsed as Record<string, unknown>;
}
