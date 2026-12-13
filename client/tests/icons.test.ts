import { describe, expect, it } from 'vitest';
import {
  hostFromAddress,
  isFreeMailHost,
  normalizeHost,
  registrableDomain,
  resolveBrandByHost,
  resolveSenderBrand,
  ICON_LIBRARY_SIZE,
} from '../src/lib/icons';

describe('icon library inventory', () => {
  it('bundles at least 500 brand assets', () => {
    expect(ICON_LIBRARY_SIZE).toBeGreaterThanOrEqual(500);
  });
});

describe('host normalization', () => {
  it('lower-cases and strips a trailing dot', () => {
    expect(normalizeHost('GitHub.COM.')).toBe('github.com');
  });

  it('rejects values that are not plain DNS names', () => {
    expect(normalizeHost('')).toBeNull();
    expect(normalizeHost('localhost')).toBeNull();
    expect(normalizeHost('https://github.com')).toBeNull();
    expect(normalizeHost('gith ub.com')).toBeNull();
    expect(normalizeHost('..com')).toBeNull();
    expect(normalizeHost('github.c')).toBeNull();
  });

  it('extracts a host from an address with a display name', () => {
    expect(hostFromAddress('GitHub <notifications@github.com>')).toBe('github.com');
    expect(hostFromAddress('support@apple.com')).toBe('apple.com');
    expect(hostFromAddress('not-an-address')).toBeNull();
  });

  it('computes a registrable domain including two-level suffixes', () => {
    expect(registrableDomain('mail.github.com')).toBe('github.com');
    expect(registrableDomain('mail.google.co.uk')).toBe('google.co.uk');
  });
});

describe('domain matching', () => {
  it('matches a mapped domain', () => {
    expect(resolveBrandByHost('github.com')?.id).toBe('github');
    expect(resolveBrandByHost('stripe.com')?.id).toBe('stripe');
  });

  it('matches a subdomain of a mapped domain', () => {
    expect(resolveBrandByHost('notifications.github.com')?.id).toBe('github');
  });

  it('never matches a lookalike domain', () => {
    expect(resolveBrandByHost('github.com.attacker.example')).toBeNull();
    expect(resolveBrandByHost('github.co')).toBeNull();
    expect(resolveBrandByHost('notgithub.com')).toBeNull();
    expect(resolveBrandByHost('github.com.evil.io')).toBeNull();
  });

  it('does not give free-mail providers a brand identity', () => {
    expect(isFreeMailHost('gmail.com')).toBe(true);
    expect(resolveSenderBrand('someone@gmail.com')).toBeNull();
    expect(resolveSenderBrand('someone@icloud.com')).toBeNull();
  });

  it('resolves a company sender', () => {
    expect(resolveSenderBrand('notifications@github.com')?.id).toBe('github');
    expect(resolveSenderBrand('alerts@nvidia.com')?.id).toBe('nvidia');
    expect(resolveSenderBrand('notifications@instagram.com')?.id).toBe('instagram');
  });

  it('uses the address, not the display name', () => {
    expect(resolveSenderBrand('GitHub <phish@example.com>')).toBeNull();
  });

  it('returns null for unknown senders so the initials fallback is used', () => {
    expect(resolveSenderBrand('hello@unknown-startup.example')).toBeNull();
    expect(resolveSenderBrand(null)).toBeNull();
  });
});
