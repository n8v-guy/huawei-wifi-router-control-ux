export type HeaderView = '' | 'tech';

export function headerViewFromSearch(tech: string | null): HeaderView {
  return tech === '1' ? 'tech' : '';
}

export function viewChangeNeedsVerification(): boolean {
  return false;
}

export function whitelistModeNeedsVerification(): boolean {
  return true;
}
