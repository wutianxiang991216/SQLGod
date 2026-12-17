export function isMacPlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const electronPlatform = window.electronAPI?.platform;
  if (electronPlatform) {
    return electronPlatform === 'darwin';
  }
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const raw = nav.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(raw);
}

export function isMacElectron(): boolean {
  return typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron) && isMacPlatform();
}

export function getModifierLabel(): string {
  return isMacPlatform() ? '⌘' : 'Ctrl+';
}
