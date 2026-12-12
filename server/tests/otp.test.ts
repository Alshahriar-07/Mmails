import { describe, expect, it } from 'vitest';
import { detectOtp, shouldPopupOtp } from '../src/services/otp';

describe('OTP detection', () => {
  it('detects a high-confidence numeric code from a known issuer', () => {
    const result = detectOtp({
      fromName: 'Google',
      fromEmail: 'no-reply@accounts.google.com',
      subject: 'Your verification code',
      snippet: 'Your Google verification code is 482913. It expires in 10 minutes.',
    });

    expect(result).not.toBeNull();
    expect(result?.code).toBe('482913');
    expect(result?.confidence).toBe('high');
    expect(result?.issuer).toBe('Google');
    expect(result?.expiresInMinutes).toBe(10);
    expect(shouldPopupOtp(result)).toBe(true);
  });

  it('detects an alphanumeric code next to strong wording', () => {
    const result = detectOtp({
      fromName: 'Discord',
      fromEmail: 'noreply@discord.com',
      subject: 'Your login code',
      snippet: 'Your one-time passcode is A1B2C3 and expires in 5 minutes.',
    });
    expect(result?.code).toBe('A1B2C3');
    expect(result?.confidence).toBe('high');
  });

  it('ignores bare numbers without verification context', () => {
    expect(
      detectOtp({
        fromName: 'Shop',
        fromEmail: 'orders@shop.example',
        subject: 'Order shipped',
        snippet: 'Tracking reference 123456 is on its way.',
      }),
    ).toBeNull();
  });

  it('never treats a year as a verification code', () => {
    expect(
      detectOtp({
        fromName: 'Example',
        fromEmail: 'noreply@example.com',
        subject: 'Your 2024 verification code',
        snippet: 'Use 2024 to confirm your account.',
      }),
    ).toBeNull();
  });

  it('does not treat a currency amount as a code', () => {
    expect(
      detectOtp({
        fromName: 'Bank',
        fromEmail: 'alerts@bank.example',
        subject: 'Security alert',
        snippet: 'A verification charge of $4455 was attempted.',
      }),
    ).toBeNull();
  });

  it('keeps weak-context codes from triggering popups', () => {
    const result = detectOtp({
      fromName: 'Someone',
      fromEmail: 'hello@example.com',
      subject: 'Quick note',
      snippet: 'Use code 884221 to continue.',
    });
    expect(shouldPopupOtp(result)).toBe(false);
  });

  it('detects codes inside HTML snippets without keeping markup', () => {
    const result = detectOtp({
      fromName: 'Microsoft',
      fromEmail: 'account-security@microsoft.com',
      subject: 'Security code',
      snippet: '<p>Your security code is <b>771204</b>.</p>',
    });
    expect(result?.code).toBe('771204');
    expect(result?.confidence).toBe('high');
  });
});
