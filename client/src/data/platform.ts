/**
 * Platform detection for the local-first data layer.
 *
 * Web  -> same-origin `/api` (Vercel or local Node server).
 * Android -> the bundled Rust backend on loopback port 4000.
 *
 * The Android shell injects `window.MMailsNative` from the Kotlin bootstrap. It
 * carries the loopback base URL and a per-launch session token. The token is
 * never written to disk by the web app and never appears in a URL.
 */

export type PlatformKind = 'web' | 'android';

export interface NativeBridge {
  platform?: string;
  /** Loopback origin, for example http://127.0.0.1:4000 */
  serverUrl?: string;
  /** Per-launch local API token. Async so the native side can use Keystore. */
  getApiToken?: () => string | Promise<string>;
}

declare global {
  interface Window {
    MMailsNative?: NativeBridge;
  }
}

const ANDROID_FALLBACK_ORIGIN = 'http://127.0.0.1:4000';

export function nativeBridge(): NativeBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.MMailsNative;
  if (!bridge || typeof bridge !== 'object') return null;
  return bridge;
}

export function platformKind(): PlatformKind {
  const bridge = nativeBridge();
  if (bridge && (bridge.platform === 'android' || typeof bridge.serverUrl === 'string')) return 'android';
  return 'web';
}

/**
 * API root. On Android the app talks to the loopback server; the IPv4 literal
 * is used so the request never depends on how a device resolves "localhost".
 */
export function apiBaseUrl(): string {
  const bridge = nativeBridge();
  if (platformKind() === 'android') {
    const origin = (bridge?.serverUrl ?? ANDROID_FALLBACK_ORIGIN).replace(/\/+$/, '');
    return `${origin}/api`;
  }
  return '/api';
}

/** Absolute URL for a same-origin API path (used for attachment links). */
export function apiUrl(path: string): string {
  const base = apiBaseUrl();
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

const memoryToken: { value: string | null } = { value: null };

/** Local API token, held in memory only. */
export async function localApiToken(): Promise<string | null> {
  if (platformKind() !== 'android') return null;
  if (memoryToken.value) return memoryToken.value;
  const bridge = nativeBridge();
  if (!bridge?.getApiToken) return null;
  const token = await Promise.resolve(bridge.getApiToken());
  if (typeof token === 'string' && token.length >= 16) {
    memoryToken.value = token;
    return token;
  }
  return null;
}

export async function localApiHeaders(): Promise<Record<string, string>> {
  const token = await localApiToken();
  return token ? { 'X-MMails-Local-Token': token } : {};
}

/** Forget the in-memory token (logout, reconnect, backend restart). */
export function clearLocalApiToken(): void {
  memoryToken.value = null;
}

export function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}
