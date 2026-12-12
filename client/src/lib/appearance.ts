import type { Settings, ThemeMode } from './api';

const APPEARANCE_KEY = 'mmails:appearance';

interface CachedAppearance {
  theme: 'light' | 'dark';
  textSize: Settings['textSize'];
  density: Settings['density'];
  reducedMotion: boolean;
}

export function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function systemPrefersReducedTransparency(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-transparency: reduce)').matches
  );
}

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return mode;
}

function readCache(): CachedAppearance | null {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAppearance>;
    if (parsed.theme !== 'light' && parsed.theme !== 'dark') return null;
    return {
      theme: parsed.theme,
      textSize: parsed.textSize ?? 'default',
      density: parsed.density ?? 'comfortable',
      reducedMotion: Boolean(parsed.reducedMotion),
    };
  } catch {
    return null;
  }
}

function writeCache(next: CachedAppearance): void {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable in private modes; appearance still applies.
  }
}

/**
 * Refraction is expensive: only enable it on browsers that support SVG
 * displacement in backdrop-filter and on devices with enough memory. Reduced
 * motion/transparency and compact low-end devices keep the frosted fallback.
 */
export function detectRefractionSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (systemPrefersReducedTransparency()) return false;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (typeof memory === 'number' && memory < 4) return false;
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  return (
    CSS.supports('backdrop-filter', 'url(#mm-refract-header)') ||
    CSS.supports('-webkit-backdrop-filter', 'url(#mm-refract-header)')
  );
}

export function applyChromeMetadata(resolved: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((meta) => {
    if (!meta.media || meta.media.includes(resolved)) {
      meta.setAttribute('content', resolved === 'dark' ? '#061a22' : '#e7f0ee');
    }
  });
  const root = document.documentElement;
  root.dataset.refraction = detectRefractionSupport() ? 'on' : 'off';
  root.dataset.reducedTransparency = systemPrefersReducedTransparency() ? 'true' : 'false';
}

export function applyAppearance(settings: Settings, resolved: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.dataset.accent = settings.accent;
  root.dataset.textSize = settings.textSize;
  root.dataset.density = settings.density;
  root.dataset.reducedMotion = settings.reducedMotion ? 'true' : 'false';
  root.style.colorScheme = resolved;
  writeCache({
    theme: resolved,
    textSize: settings.textSize,
    density: settings.density,
    reducedMotion: settings.reducedMotion,
  });
  applyChromeMetadata(resolved);
}

/**
 * Runs before React mounts. It uses the cached appearance so the first paint is
 * already in the right theme, then the server settings take over.
 */
export function applyDefaultAppearance(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const cached = readCache();
  const resolved = cached?.theme ?? (systemPrefersDark() ? 'dark' : 'light');
  root.dataset.theme = resolved;
  root.dataset.accent = 'teal';
  root.dataset.textSize = cached?.textSize ?? 'default';
  root.dataset.density = cached?.density ?? 'comfortable';
  root.dataset.reducedMotion = cached?.reducedMotion ? 'true' : 'false';
  root.style.colorScheme = resolved;
  applyChromeMetadata(resolved);
}
