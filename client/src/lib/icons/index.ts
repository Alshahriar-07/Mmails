/**
 * Local sender-icon resolution.
 *
 * Everything here runs offline against the bundled registry. No sender address,
 * domain or message leaves the device to fetch an icon.
 *
 * Matching rules:
 *  - the address is parsed, not the display name;
 *  - the host is lower-cased, trailing dot removed, and must be plain ASCII
 *    (IDN/punycode hosts fall back to initials instead of guessing);
 *  - a host matches only an exact mapped domain or a subdomain of it;
 *  - "github.com.attacker.example" therefore never matches github.com;
 *  - free-mail providers resolve to initials so the sender's own identity is
 *    not confused with a company brand.
 */

import { BRAND_ICONS, type BrandIconEntry } from './registry.generated';

export type { BrandIconEntry };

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
  'tuta.com',
  'qq.com',
  '163.com',
  '126.com',
  'sina.com',
  'naver.com',
  'daum.net',
  'mail.ru',
  'inbox.com',
  'gmx.de',
  'web.de',
  't-online.de',
  'orange.fr',
  'laposte.net',
  'libero.it',
  'seznam.cz',
]);

/** Multi-label public suffixes used only to explain a host, not to match. */
const TWO_LEVEL_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.nz',
  'co.jp', 'co.kr', 'co.in', 'co.za', 'com.br', 'com.mx', 'com.ar', 'com.sg',
  'com.hk', 'com.tr', 'com.cn', 'com.bd', 'com.pk', 'com.ng', 'co.id', 'com.my',
]);

const DOMAIN_INDEX = new Map<string, BrandIconEntry>();
for (const entry of BRAND_ICONS) {
  for (const domain of entry.domains) DOMAIN_INDEX.set(domain.toLowerCase(), entry);
}

/** Normalize a host or return null when it is not a plain DNS name. */
export function normalizeHost(value: string | null | undefined): string | null {
  if (!value) return null;
  const host = value.trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253) return null;
  if (!/^[a-z0-9.-]+$/.test(host)) return null;
  if (!host.includes('.') || host.startsWith('.') || host.includes('..') || host.includes('.-')) return null;
  const labels = host.split('.');
  if (labels.some((label) => !label || label.length > 63 || label.startsWith('-') || label.endsWith('-'))) {
    return null;
  }
  if (!/^[a-z]{2,}$/.test(labels[labels.length - 1] ?? '')) return null;
  return host;
}

/** Extract the host from an address. Display names and angle brackets are ignored. */
export function hostFromAddress(address: string | null | undefined): string | null {
  if (!address) return null;
  const trimmed = address.trim();
  const angle = trimmed.lastIndexOf('<');
  const plain = angle >= 0 ? trimmed.slice(angle + 1).replace(/>$/, '') : trimmed;
  const at = plain.lastIndexOf('@');
  if (at < 1 || at === plain.length - 1) return null;
  return normalizeHost(plain.slice(at + 1));
}

export function registrableDomain(host: string): string {
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const lastTwo = parts.slice(-2).join('.');
  if (TWO_LEVEL_SUFFIXES.has(lastTwo) && parts.length >= 3) return parts.slice(-3).join('.');
  return lastTwo;
}

export function isFreeMailHost(host: string): boolean {
  return FREE_MAIL.has(host) || FREE_MAIL.has(registrableDomain(host));
}

/** Match a host against the trusted domain map, with strict label boundaries. */
export function resolveBrandByHost(host: string | null | undefined): BrandIconEntry | null {
  const normalized = normalizeHost(host);
  if (!normalized) return null;
  if (isFreeMailHost(normalized)) return null;

  const labels = normalized.split('.');
  for (let index = 0; index < labels.length - 1; index += 1) {
    const candidate = labels.slice(index).join('.');
    const match = DOMAIN_INDEX.get(candidate);
    if (match) return match;
  }
  return null;
}

/** Resolve a brand icon from a sender address. Never uses the display name. */
export function resolveSenderBrand(address: string | null | undefined): BrandIconEntry | null {
  return resolveBrandByHost(hostFromAddress(address));
}

/** Build the local asset URL for a registry entry. */
export function brandIconSrc(entry: BrandIconEntry): string {
  return `/${entry.file}`;
}

export const ICON_LIBRARY_SIZE = BRAND_ICONS.length;
