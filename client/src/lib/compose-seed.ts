export interface ComposeSeed {
  mode: 'new' | 'reply' | 'replyAll' | 'forward';
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  threadId?: string;
  inReplyTo?: string | null;
  references?: string[];
}

const KEY = 'mmails:compose';

export function seedCompose(seed: ComposeSeed): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(seed));
  } catch {
    // Session storage may be unavailable; compose still opens empty.
  }
}

export function takeComposeSeed(): ComposeSeed | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const parsed = JSON.parse(raw) as ComposeSeed;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      mode: parsed.mode ?? 'new',
      to: Array.isArray(parsed.to) ? parsed.to : [],
      cc: Array.isArray(parsed.cc) ? parsed.cc : [],
      bcc: Array.isArray(parsed.bcc) ? parsed.bcc : [],
      subject: typeof parsed.subject === 'string' ? parsed.subject : '',
      body: typeof parsed.body === 'string' ? parsed.body : '',
      threadId: typeof parsed.threadId === 'string' ? parsed.threadId : undefined,
      inReplyTo: typeof parsed.inReplyTo === 'string' ? parsed.inReplyTo : null,
      references: Array.isArray(parsed.references) ? parsed.references : [],
    };
  } catch {
    return null;
  }
}

export function quoteText(author: string, date: string, text: string): string {
  const quoted = text
    .split('\n')
    .slice(0, 200)
    .map((line) => `> ${line}`)
    .join('\n');
  return `\n\nOn ${date}, ${author} wrote:\n${quoted}`;
}
