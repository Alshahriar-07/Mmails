const STRONG_CONTEXT =
  /(verification code|verify(?:ing)? code|security code|authentication code|confirmation code|one[-\s]?time (?:code|passcode|password|pin)|passcode|login code|sign[-\s]?in code|2fa code|access code|\botp\b|code is|code:|use code)/i;

const LABELED_CODE =
  /(?:code|otp|pin|passcode)\D{0,24}(\d{4,8})(?!\d)/i;

const STANDALONE_CODE = /(?:^|[^\d])(\d{4,8})(?!\d)/;

const FALSE_POSITIVES = new Set(['2024', '2025', '2026', '2027', '0000', '1234', '1111']);

/**
 * Detects a verification code in message text only when the surrounding words
 * make it unambiguous. Nothing is stored; this runs in memory per message.
 */
export function detectVerificationCode(
  text: string | null | undefined,
  subject?: string | null,
): string | null {
  const haystack = `${subject ?? ''}\n${text ?? ''}`.trim();
  if (!haystack || !STRONG_CONTEXT.test(haystack)) return null;

  const labeled = haystack.match(LABELED_CODE);
  if (labeled?.[1] && !FALSE_POSITIVES.has(labeled[1])) return labeled[1];

  const lines = haystack.split(/\n+/);
  for (const line of lines) {
    const match = line.trim().match(STANDALONE_CODE);
    if (match?.[1] && !FALSE_POSITIVES.has(match[1])) return match[1];
  }

  return null;
}

export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}
