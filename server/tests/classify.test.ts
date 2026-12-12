import { describe, expect, it } from 'vitest';
import { classifyMessage, detectAuthSignals, type ClassificationInput } from '../src/services/classify';
import type { RuleRow } from '../src/lib/types';

const accountEmail = 'me@example.com';

function input(overrides: Partial<ClassificationInput>): ClassificationInput {
  return {
    accountEmail,
    fromName: 'Example Sender',
    fromEmail: 'sender@example.com',
    subject: 'Hello',
    snippet: '',
    labelIds: [],
    headers: {},
    ...overrides,
  };
}

function rule(overrides: Partial<RuleRow>): RuleRow {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Test rule',
    enabled: true,
    position: 0,
    conditionType: 'domain',
    conditionValue: 'example.com',
    targetCategory: 'channels',
    ...overrides,
  };
}

describe('authentication detection', () => {
  it('flags verification mail from an identity provider', () => {
    const signals = detectAuthSignals(
      input({
        fromName: 'Google',
        fromEmail: 'no-reply@accounts.google.com',
        subject: 'Verification code',
        snippet: 'Your verification code is 882211.',
      }),
    );
    expect(signals.isAuth).toBe(true);
    expect(signals.securitySensitive).toBe(true);
  });

  it('does not flag a marketing newsletter mentioning security', () => {
    const signals = detectAuthSignals(
      input({
        fromName: 'Tech Weekly',
        fromEmail: 'news@tech.example',
        subject: 'Security newsletter: password tips',
        snippet: 'This week we discuss password managers and login hygiene.',
        headers: { 'list-unsubscribe': '<mailto:unsubscribe@tech.example>' },
      }),
    );
    expect(signals.isAuth).toBe(false);
  });
});

describe('classification priority', () => {
  it('puts confirmed auth above user rules', () => {
    const result = classifyMessage(
      input({
        fromName: 'Google',
        fromEmail: 'no-reply@accounts.google.com',
        subject: 'Security alert',
        snippet: 'A new sign-in was detected. If this was not you, secure your account.',
      }),
      [rule({ conditionValue: 'google.com', targetCategory: 'channels' })],
    );
    expect(result.category).toBe('auth');
    expect(result.source).toBe('auth_detection');
    expect(result.securitySensitive).toBe(true);
  });

  it('applies ordered user rules before defaults', () => {
    const result = classifyMessage(
      input({ fromEmail: 'daily@newsletter.example', subject: 'The weekly digest' }),
      [
        rule({ id: 'a', position: 0, conditionType: 'domain', conditionValue: 'other.example', targetCategory: 'github' }),
        rule({ id: 'b', position: 1, conditionType: 'subject', conditionValue: 'weekly digest', targetCategory: 'channels' }),
      ],
    );
    expect(result.category).toBe('channels');
    expect(result.source).toBe('rule');
    expect(result.matchedRuleId).toBe('b');
  });

  it('skips disabled rules', () => {
    const result = classifyMessage(
      input({ fromEmail: 'ada@example.org', fromName: 'Ada Lovelace', subject: 'Lunch', toEmails: [accountEmail] } as never),
      [rule({ enabled: false, conditionType: 'sender', conditionValue: 'ada@example.org', targetCategory: 'github' })],
    );
    expect(result.category).toBe('inbox');
  });

  it('sorts GitHub mail before other defaults', () => {
    const result = classifyMessage(
      input({
        fromName: 'GitHub',
        fromEmail: 'notifications@github.com',
        subject: '[GitHub] A pull request was merged',
        snippet: 'Your PR is merged.',
      }),
    );
    expect(result.category).toBe('github');
    expect(result.updateKind).toBeNull();
  });

  it('routes Gmail social mail to Others and the Updates feed', () => {
    const result = classifyMessage(
      input({ labelIds: ['CATEGORY_SOCIAL'], subject: 'You have a new follower' }),
    );
    expect(result.category).toBe('others');
    expect(result.updateKind).toBe('social');
  });

  it('routes Gmail promotional mail to Others and the Updates feed', () => {
    const result = classifyMessage(input({ labelIds: ['CATEGORY_PROMOTIONS'], subject: '50% off' }));
    expect(result.category).toBe('others');
    expect(result.updateKind).toBe('promotions');
  });

  it('treats List-Unsubscribe mail as a newsletter channel', () => {
    const result = classifyMessage(
      input({
        fromEmail: 'news@nasa.gov',
        fromName: 'NASA',
        subject: 'Mission update',
        headers: { 'list-unsubscribe': '<mailto:unsubscribe@nasa.gov>' },
      }),
    );
    expect(result.category).toBe('channels');
    expect(result.updateKind).toBe('newsletters');
  });

  it('keeps bulk notifications out of Inbox', () => {
    const result = classifyMessage(
      input({
        fromEmail: 'alerts@service.example',
        subject: 'Usage report',
        headers: { precedence: 'bulk' },
      }),
    );
    expect(result.category).toBe('others');
  });

  it('keeps direct personal mail in Inbox', () => {
    const result = classifyMessage(
      input({
        fromName: 'Ada Lovelace',
        fromEmail: 'ada@example.org',
        subject: 'Dinner on Friday?',
        toEmails: [accountEmail],
      } as never),
    );
    expect(result.category).toBe('inbox');
    expect(result.source).toBe('default');
  });

  it('falls back to Others when no signal matches', () => {
    const result = classifyMessage(
      input({
        fromName: '',
        fromEmail: '',
        subject: '',
        snippet: '',
      }),
    );
    expect(result.category).toBe('others');
  });
});
