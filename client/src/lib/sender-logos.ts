/**
 * Sender logos are an opt-in privacy trade-off.
 *
 * Gmail data is covered by Google's API Services User Data Policy. That policy
 * allows a transfer to a third party only for a visible user-facing feature and
 * only with the user's consent, so this is off until the person turns it on.
 * We send only the registrable domain (never the address or message) to
 * DuckDuckGo's icon endpoint, cache the result locally, and never look up
 * free-mail providers.
 */

const PREF_KEY = 'mmails:sender-logos';
const CACHE_PREFIX = 'mmails:logo:';
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const FAILURE_TTL = 7 * 24 * 60 * 60 * 1000;

const TWO_LEVEL_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.nz',
  'co.jp',
  'co.kr',
  'co.in',
  'co.za',
  'com.br',
  'com.mx',
  'com.ar',
  'com.sg',
  'com.hk',
  'com.tr',
  'com.cn',
]);

const FREE_MAIL = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'outlook.co.uk',
  'hotmail.com',
  'hotmail.co.uk',
  'live.com',
  'live.co.uk',
  'msn.com',
  'yahoo.com',
  'yahoo.co.uk',
  'yahoo.co.in',
  'ymail.com',
  'rocketmail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'gmx.com',
  'gmx.net',
  'mail.com',
  'yandex.com',
  'yandex.ru',
  'zoho.com',
  'fastmail.com',
  'hey.com',
  'tutanota.com',
  'qq.com',
  '163.com',
  '126.com',
  'sina.com',
  'naver.com',
  'daum.net',
]);

export function getSenderLogoPreference(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === 'on';
  } catch {
    return false;
  }
}

export function setSenderLogoPreference(enabled: boolean): void {
  try {
    localStorage.setItem(PREF_KEY, enabled ? 'on' : 'off');
  } catch {
    // Ignore storage failures; the UI still reflects the choice for this session.
  }
  window.dispatchEvent(new CustomEvent('mmails:sender-logos', { detail: { enabled } }));
}

export function senderLogosEnabled(): boolean {
  return getSenderLogoPreference();
}

export function emailDomain(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf('@');
  if (at < 1) return null;
  const domain = email
    .slice(at + 1)
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  if (!domain || domain.length > 253) return null;
  if (!/^[a-z0-9.-]+$/.test(domain)) return null;
  if (!domain.includes('.')) return null;
  if (domain.startsWith('.') || domain.includes('..')) return null;
  return domain;
}

export function registrableDomain(domain: string): string {
  const parts = domain.split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  if (TWO_LEVEL_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

export function isFreeMailDomain(domain: string): boolean {
  return FREE_MAIL.has(domain);
}

interface LogoCacheEntry {
  url: string | null;
  at: number;
  failed?: boolean;
}

function cacheKey(domain: string): string {
  return `${CACHE_PREFIX}${domain}`;
}

function readCache(domain: string): LogoCacheEntry | null {
  try {
    const raw = localStorage.getItem(cacheKey(domain));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LogoCacheEntry;
    if (!parsed || typeof parsed.at !== 'number') return null;
    const ttl = parsed.failed ? FAILURE_TTL : CACHE_TTL;
    if (Date.now() - parsed.at > ttl) {
      localStorage.removeItem(cacheKey(domain));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(domain: string, entry: LogoCacheEntry): void {
  try {
    localStorage.setItem(cacheKey(domain), JSON.stringify(entry));
  } catch {
    // A full cache is harmless; the image itself is still browser-cached.
  }
}

/**
 * Returns a DuckDuckGo icon URL for a sender, or null when logos are disabled,
 * the sender uses a free-mail provider, or a previous lookup failed.
 */
export function senderLogoUrl(email: string | null | undefined): string | null {
  if (!getSenderLogoPreference()) return null;
  const domain = emailDomain(email);
  if (!domain) return null;
  const registrable = registrableDomain(domain);
  if (!registrable || isFreeMailDomain(registrable)) return null;

  const cached = readCache(registrable);
  if (cached) return cached.failed ? null : cached.url;
  return `https://icons.duckduckgo.com/ip3/${encodeURIComponent(registrable)}.ico`;
}

/** Record that the image loaded (or failed) so we do not re-request it. */
export function rememberLogoResult(email: string | null | undefined, ok: boolean): void {
  if (!getSenderLogoPreference()) return;
  const domain = emailDomain(email);
  if (!domain) return;
  const registrable = registrableDomain(domain);
  if (!registrable) return;
  writeCache(registrable, {
    url: ok ? `https://icons.duckduckgo.com/ip3/${encodeURIComponent(registrable)}.ico` : null,
    at: Date.now(),
    failed: !ok,
  });
}

export function clearSenderLogoCache(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(CACHE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // Ignore.
  }
}
