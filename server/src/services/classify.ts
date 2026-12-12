import type { Category, CategorySource, RuleConditionType, RuleRow, UpdateKind } from '../lib/types';

export interface ClassificationInput {
  accountEmail: string;
  fromName?: string | null;
  fromEmail?: string | null;
  subject?: string | null;
  snippet?: string | null;
  labelIds?: string[] | null;
  headers?: Record<string, string> | null;
  hasAttachments?: boolean;
}

export interface AuthSignal {
  isAuth: boolean;
  securitySensitive: boolean;
  reason: string | null;
}

export interface ClassificationResult {
  category: Category;
  source: CategorySource;
  reason: string;
  matchedRuleId: string | null;
  updateKind: UpdateKind | null;
  securitySensitive: boolean;
}

const AUTH_ISSUER_DOMAINS = [
  'accounts.google.com',
  'google.com',
  'apple.com',
  'icloud.com',
  'microsoft.com',
  'live.com',
  'okta.com',
  'auth0.com',
  'duosecurity.com',
  'amazon.com',
  'paypal.com',
  'stripe.com',
  'coinbase.com',
  'binance.com',
  'wise.com',
  'revolut.com',
  'binance.us',
];

const AUTH_SUBJECT =
  /(verification|verify|one[-\s]?time (?:code|passcode|password|pin)|otp\b|passcode|security code|authentication code|sign[-\s]?in|log[-\s]?in|login attempt|password reset|reset your password|confirm your (?:email|account)|two[-\s]?factor|2fa\b|magic link|security alert|suspicious activity|new device|account (?:alert|notice)|verify your identity)/i;

const AUTH_BODY =
  /(verification code|verify(?:ing)? your|one[-\s]?time (?:code|passcode|password|pin)|otp\b|passcode|security code|authentication code|sign[-\s]?in code|login code|use the code|enter the code|password reset|reset your password|confirm your (?:email|account)|two[-\s]?factor|2fa\b|magic link|security alert|suspicious activity|do not share (?:this|the) code)/i;

const CODE_NEARBY = /(\bcode\b|\bcódigo\b|\bpin\b|\bots?\b|passcode)/i;

const NEWSLETTER_SUBJECT =
  /(newsletter|digest|weekly|daily brief|this week|issue\s*#?\d+|roundup|announcement|release notes|product update|changelog|what'?s new|monthly update)/i;

const NEWSLETTER_SENDER = /^(news|newsletter|newsletters|updates?|digest|hello|team|community|announce|announcements|marketing|insights|editorial|mailer|info)$/i;

const AUTOMATED_SENDER =
  /(no-?reply|do-?not-?reply|donotreply|mailer-daemon|notifications?|automated|bounce|postmaster|alerts?)$/i;

function domainOf(email: string | null | undefined): string {
  if (!email) return '';
  const at = email.lastIndexOf('@');
  return at === -1 ? '' : email.slice(at + 1).toLowerCase().replace(/[>,;\s]+$/g, '');
}

function localPartOf(email: string | null | undefined): string {
  if (!email) return '';
  const at = email.indexOf('@');
  return (at === -1 ? email : email.slice(0, at)).toLowerCase();
}

export function domainMatches(domain: string, pattern: string): boolean {
  const clean = pattern.trim().toLowerCase().replace(/^@/, '');
  if (!clean) return false;
  return domain === clean || domain.endsWith(`.${clean}`);
}

export function detectAuthSignals(input: ClassificationInput): AuthSignal {
  const subject = (input.subject ?? '').trim();
  const snippet = (input.snippet ?? '').trim();
  const domain = domainOf(input.fromEmail);
  const local = localPartOf(input.fromEmail);
  const labels = input.labelIds ?? [];

  const subjectHit = AUTH_SUBJECT.test(subject);
  const bodyHit = AUTH_BODY.test(`${subject} ${snippet}`);
  const codeAdjacent = CODE_NEARBY.test(`${subject} ${snippet}`) && /\b[A-Z0-9]{4,8}\b/i.test(`${subject} ${snippet}`);
  const issuerDomain = AUTH_ISSUER_DOMAINS.some((candidate) => domainMatches(domain, candidate));
  const issuerLocal = /^(security|account|accounts|verify|verification|auth|no-?reply|noreply|login|signin)/i.test(local);

  const strongCombo = subjectHit && (bodyHit || codeAdjacent);
  const issuerCombo = issuerDomain && (subjectHit || bodyHit);
  const marketingNoise = /(newsletter|promotion|sale|offer|digest|unsubscribe)/i.test(subject);
  const isAuth = Boolean(!marketingNoise && (strongCombo || issuerCombo));

  let reason: string | null = null;
  if (strongCombo) {
    reason = subjectHit
      ? 'Subject reads like a verification or security message.'
      : 'Message contains account verification wording.';
  } else if (issuerCombo) {
    reason = 'Sender is a known account-security provider.';
  }

  return {
    isAuth,
    securitySensitive: isAuth || subjectHit,
    reason,
  };
}

function matchesRule(rule: RuleRow, input: ClassificationInput): boolean {
  const value = rule.conditionValue.trim();
  if (!value) return false;

  switch (rule.conditionType) {
    case 'sender': {
      const fromEmail = (input.fromEmail ?? '').toLowerCase();
      const fromName = (input.fromName ?? '').toLowerCase();
      const needle = value.toLowerCase();
      return fromEmail === needle || fromName.includes(needle);
    }
    case 'domain':
      return domainMatches(domainOf(input.fromEmail), value);
    case 'subject':
      return (input.subject ?? '').toLowerCase().includes(value.toLowerCase());
    case 'gmail_label':
      return (input.labelIds ?? []).some((label) => label.toLowerCase() === value.toLowerCase());
    default:
      return false;
  }
}

function ruleDescription(rule: RuleRow): string {
  switch (rule.conditionType) {
    case 'sender':
      return `sender matches “${rule.conditionValue}”`;
    case 'domain':
      return `sender domain is ${rule.conditionValue}`;
    case 'subject':
      return `subject contains “${rule.conditionValue}”`;
    case 'gmail_label':
      return `Gmail label is ${rule.conditionValue}`;
    default:
      return 'rule matched';
  }
}

/**
 * Classification priority:
 * 1. confirmed Auth/OTP detection
 * 2. manual corrections (applied by the caller, see category-service)
 * 3. ordered enabled user rules
 * 4. default pipeline: GitHub → Social/Updates → Channels → Inbox → Others
 */
export function classifyMessage(
  input: ClassificationInput,
  rules: RuleRow[] = [],
): ClassificationResult {
  const auth = detectAuthSignals(input);
  if (auth.isAuth) {
    return {
      category: 'auth',
      source: 'auth_detection',
      reason: auth.reason ?? 'Detected as an authentication or security message.',
      matchedRuleId: null,
      updateKind: null,
      securitySensitive: true,
    };
  }

  const enabledRules = [...rules].filter((rule) => rule.enabled).sort((a, b) => a.position - b.position);
  for (const rule of enabledRules) {
    if (matchesRule(rule, input)) {
      return {
        category: rule.targetCategory,
        source: 'rule',
        reason: `Matched rule “${rule.name}” — ${ruleDescription(rule)}.`,
        matchedRuleId: rule.id,
        updateKind: null,
        securitySensitive: auth.securitySensitive,
      };
    }
  }

  return classifyByDefault(input, auth.securitySensitive);
}

export function classifyByDefault(input: ClassificationInput, securitySensitive = false): ClassificationResult {
  const fromEmail = input.fromEmail ?? '';
  const fromName = input.fromName ?? '';
  const domain = domainOf(fromEmail);
  const local = localPartOf(fromEmail);
  const subject = input.subject ?? '';
  const labels = input.labelIds ?? [];
  const headers = input.headers ?? {};

  const base = {
    source: 'default' as CategorySource,
    matchedRuleId: null,
    securitySensitive,
  };

  const isGitHub =
    domainMatches(domain, 'github.com') ||
    domainMatches(domain, 'githubmail.com') ||
    /\bgithub\b/i.test(fromName) ||
    /\[GitHub\]|github\.com\/|\bgithub (?:notification|security|support)\b/i.test(subject);

  if (isGitHub) {
    return {
      ...base,
      category: 'github',
      updateKind: null,
      reason: 'Sent by GitHub (sender domain or GitHub notification subject).',
    };
  }

  if (labels.includes('CATEGORY_SOCIAL')) {
    return {
      ...base,
      category: 'others',
      updateKind: 'social',
      reason: 'Gmail marks this message as social mail, so it is in Others and the Updates feed.',
    };
  }

  if (labels.includes('CATEGORY_PROMOTIONS')) {
    return {
      ...base,
      category: 'others',
      updateKind: 'promotions',
      reason: 'Gmail marks this message as promotional, so it is in Others and the Updates feed.',
    };
  }

  const hasUnsubscribe = Boolean(headers['list-unsubscribe'] || headers['list-unsubscribe-post']);
  const newsletterSignal =
    NEWSLETTER_SUBJECT.test(subject) || (hasUnsubscribe && NEWSLETTER_SENDER.test(local));

  if (hasUnsubscribe || newsletterSignal) {
    return {
      ...base,
      category: 'channels',
      updateKind: 'newsletters',
      reason: hasUnsubscribe
        ? 'Newsletter-style message with a List-Unsubscribe header.'
        : 'Subject or sender looks like a newsletter or product update.',
    };
  }

  const precedence = (headers.precedence ?? '').toLowerCase();
  const autoSubmitted = headers['auto-submitted'];
  const automated =
    precedence === 'bulk' ||
    precedence === 'list' ||
    (autoSubmitted !== undefined && autoSubmitted.toLowerCase() !== 'no') ||
    AUTOMATED_SENDER.test(local) ||
    labels.includes('CATEGORY_UPDATES') ||
    labels.includes('CATEGORY_FORUMS');

  if (automated) {
    return {
      ...base,
      category: 'others',
      updateKind: null,
      reason: 'Automated or bulk message without a newsletter signal.',
    };
  }

  const recipients = (input as ClassificationInput & { toEmails?: string[] }).toEmails ?? [];
  const addressedDirectly = recipients.some((to) => to.toLowerCase() === input.accountEmail.toLowerCase());

  if (addressedDirectly || (fromName && !automated)) {
    return {
      ...base,
      category: 'inbox',
      updateKind: null,
      reason: addressedDirectly
        ? 'Addressed directly to you and not bulk mail.'
        : 'Direct-looking personal message.',
    };
  }

  return {
    ...base,
    category: 'others',
    updateKind: null,
    reason: 'No category signal matched, so it falls back to Others.',
  };
}

export function categorizeRowToRule(row: {
  id: string;
  name: string;
  enabled: number | boolean;
  position: number;
  condition_type: RuleConditionType;
  condition_value: string;
  target_category: Category;
}): RuleRow {
  return {
    id: row.id,
    name: row.name,
    enabled: Boolean(row.enabled),
    position: Number(row.position),
    conditionType: row.condition_type,
    conditionValue: row.condition_value,
    targetCategory: row.target_category,
  };
}

/** Reason text shown by “Why here?” when a manual correction is active. */
export function manualReason(category: Category): string {
  return `You moved this conversation to ${category} manually.`;
}
