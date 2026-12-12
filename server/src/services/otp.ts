export type OtpConfidence = 'high' | 'medium' | 'low';

export interface OtpDetection {
  code: string;
  confidence: OtpConfidence;
  score: number;
  issuer: string | null;
  expiresInMinutes: number | null;
  reason: string;
}

export interface OtpInput {
  fromName?: string | null;
  fromEmail?: string | null;
  subject?: string | null;
  snippet?: string | null;
  text?: string | null;
}

const STRONG_CONTEXT =
  /(verification code|verify(?:ing)? code|security code|authentication code|confirmation code|one[-\s]?time (?:code|passcode|password|pin)|passcode|login code|sign[-\s]?in code|2fa code|access code|\botp\b)/i;

const WEAK_CONTEXT = /\b(code|pin|token|verify|verification|authenticate)\b/i;

const AUTH_ISSUER_DOMAIN =
  /(^|\.)(google\.com|googlemail\.com|apple\.com|icloud\.com|microsoft\.com|live\.com|amazon\.com|paypal\.com|stripe\.com|github\.com|coinbase\.com|binance\.com|okta\.com|auth0\.com|duosecurity\.com|wise\.com|revolut\.com|discord\.com|telegram\.org|whatsapp\.com|facebook\.com|instagram\.com|linkedin\.com|x\.com|twitter\.com)$/i;

const ISSUER_LOCAL = /(security|accounts?|verify|verification|auth|no-?reply|noreply|login|signin|team|support|notifications?)/i;

function stripHtml(value: string): string {
  return value
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

interface Candidate {
  code: string;
  index: number;
  length: number;
  score: number;
  strong: boolean;
  weak: boolean;
  reason: string;
}

function isYear(value: string): boolean {
  return /^(19|20)\d{2}$/.test(value);
}

function hasCurrencyOrUnitNeighbour(text: string, index: number, length: number): boolean {
  const before = text.slice(Math.max(0, index - 2), index);
  const after = text.slice(index + length, index + length + 2);
  return /[$€£₹]/.test(before) || /^(%|px|kb|mb|gb|am|pm|kg|km)/i.test(after);
}

function collectCandidates(text: string): Candidate[] {
  const candidates: Candidate[] = [];
  const seen = new Set<string>();

  const consider = (match: RegExpExecArray, pattern: 'numeric' | 'alnum') => {
    const code = match[0];
    if (isYear(code)) return;
    if (hasCurrencyOrUnitNeighbour(text, match.index, code.length)) return;

    const start = Math.max(0, match.index - 70);
    const end = Math.min(text.length, match.index + code.length + 70);
    const window = text.slice(start, end);

    const strong = STRONG_CONTEXT.test(window);
    const weak = !strong && WEAK_CONTEXT.test(window);
    if (!strong && !weak) return;

    const key = `${code}:${match.index}`;
    if (seen.has(key)) return;
    seen.add(key);

    let score = 0;
    if (strong) score += 2;
    else if (weak) score += 1;
    if (pattern === 'numeric') score += 1;
    if (code.length === 6) score += 1;
    if (code.length === 4 || code.length === 8) score += 0;
    if (STRONG_CONTEXT.test(text.slice(0, Math.min(text.length, 200)))) score += 1;

    candidates.push({
      code,
      index: match.index,
      length: code.length,
      score,
      strong,
      weak,
      reason: strong ? 'Verification wording sits beside the code.' : 'Code-like digits appear near security wording.',
    });
  };

  const numeric = /\b\d{4,8}\b/g;
  let match: RegExpExecArray | null;
  while ((match = numeric.exec(text)) !== null) consider(match, 'numeric');

  const alnum = /\b(?=[A-Z0-9]{6,8}\b)(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,8}\b/g;
  while ((match = alnum.exec(text)) !== null) {
    // Skip if this span was already captured as numeric.
    if (/^\d+$/.test(match[0])) continue;
    consider(match, 'alnum');
  }

  return candidates;
}

function extractIssuer(input: OtpInput): string | null {
  const name = (input.fromName ?? '').trim();
  if (name) {
    const cleaned = name
      .replace(/\b(no[-\s]?reply|do[-\s]?not[-\s]?reply|notifications?|notify|automated|mailer)\b/gi, '')
      .replace(/[<>,;]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 2) return cleaned.slice(0, 80);
  }
  const email = (input.fromEmail ?? '').trim();
  const at = email.lastIndexOf('@');
  if (at > 0) {
    const domain = email.slice(at + 1).toLowerCase();
    const root = domain.split('.').slice(-2, -1)[0] ?? domain;
    if (root) return root.charAt(0).toUpperCase() + root.slice(1);
  }
  return null;
}

function extractExpiry(text: string): number | null {
  const match = /(?:expires?|valid)\s*(?:in|for|within)?\s*(\d{1,2})\s*(?:min|mins|minutes)/i.exec(text);
  if (!match || !match[1]) return null;
  const minutes = Number(match[1]);
  return Number.isFinite(minutes) && minutes > 0 && minutes <= 60 ? minutes : null;
}

/**
 * Extract at most one OTP candidate. Callers must keep the returned value in
 * memory only: it must never be persisted, logged, analysed or pushed.
 */
export function detectOtp(input: OtpInput): OtpDetection | null {
  const subject = stripHtml(input.subject ?? '');
  const body = stripHtml([input.snippet, input.text].filter(Boolean).join(' '));
  const combined = `${subject} ${body}`.trim();
  if (!combined) return null;

  const subjectStrong = STRONG_CONTEXT.test(subject);
  const senderEmail = input.fromEmail ?? '';
  const senderDomain = senderEmail.slice(senderEmail.lastIndexOf('@') + 1);
  const local = senderEmail.slice(0, Math.max(0, senderEmail.lastIndexOf('@')));
  const trustedIssuer = AUTH_ISSUER_DOMAIN.test(senderDomain) || ISSUER_LOCAL.test(local);

  const candidates = collectCandidates(combined);
  if (candidates.length === 0) return null;

  for (const candidate of candidates) {
    if (subjectStrong) candidate.score += 2;
    if (trustedIssuer) candidate.score += 1;
    if (extractExpiry(combined) !== null) candidate.score += 1;
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  const best = candidates[0];
  if (!best) return null;
  if (best.score < 2 || (!best.strong && !subjectStrong)) return null;

  let confidence: OtpConfidence = 'low';
  if (best.score >= 5 && best.strong) confidence = 'high';
  else if (best.score >= 3 && best.strong) confidence = 'medium';
  else if (best.score >= 4) confidence = 'medium';

  const reason = [
    best.strong ? 'surrounded by verification wording' : 'near weak security wording',
    subjectStrong ? 'subject mentions a verification code' : null,
    trustedIssuer ? 'sender resembles an account provider' : null,
  ]
    .filter(Boolean)
    .join(', ');

  return {
    code: best.code,
    confidence,
    score: best.score,
    issuer: extractIssuer(input),
    expiresInMinutes: extractExpiry(combined),
    reason,
  };
}

/** Only high-confidence codes are allowed to trigger automatic popups. */
export function shouldPopupOtp(result: OtpDetection | null): result is OtpDetection {
  return result !== null && result.confidence === 'high';
}
