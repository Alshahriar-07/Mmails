import sanitizeHtml from 'sanitize-html';

const BLOCKED_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const ALLOWED_TAGS = [
  'a', 'abbr', 'address', 'article', 'aside', 'b', 'blockquote', 'br', 'caption', 'center', 'cite', 'code',
  'col', 'colgroup', 'dd', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4',
  'h5', 'h6', 'header', 'hr', 'i', 'img', 'li', 'main', 'ol', 'p', 'pre', 's', 'section', 'small', 'span',
  'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
];

const ALLOWED_ATTRIBUTES: sanitizeHtml.IOptions['allowedAttributes'] = {
  a: ['href', 'name', 'title', 'target', 'rel'],
  img: ['src', 'alt', 'title', 'width', 'height', 'data-mmails-blocked', 'data-mmails-blocked-src'],
  table: ['width', 'cellpadding', 'cellspacing', 'border', 'align', 'role'],
  td: ['width', 'height', 'colspan', 'rowspan', 'align', 'valign'],
  th: ['width', 'height', 'colspan', 'rowspan', 'align', 'valign'],
  div: ['align'],
  p: ['align'],
  span: ['align'],
  font: ['color', 'size', 'face'],
  '*': ['style', 'class'],
};

function rewriteRemoteImage(attribs: Record<string, string>): { tagName: string; attribs: Record<string, string> } {
  const src = attribs.src ?? '';
  const isRemote = /^https?:/i.test(src);
  const isCid = /^cid:/i.test(src);

  if (!isRemote && !isCid) {
    return { tagName: 'img', attribs };
  }

  const next: Record<string, string> = { ...attribs };
  next.src = BLOCKED_PIXEL;
  next['data-mmails-blocked'] = '1';
  if (isRemote) next['data-mmails-blocked-src'] = src;
  next.alt = attribs.alt || 'Blocked remote image';
  delete next.width;
  delete next.height;
  return { tagName: 'img', attribs: next };
}

export interface SanitizeOptions {
  /** When true, remote http(s) images stay blocked behind a placeholder. */
  blockRemoteImages?: boolean;
  allowStyles?: boolean;
}

/**
 * Sanitizes untrusted email HTML. Scripts, forms, frames, event handlers and
 * remote tracking pixels are removed or neutralised. Never execute email HTML
 * directly in the app document: the client renders the result in a sandboxed iframe.
 */
export function sanitizeEmailHtml(html: string, options: SanitizeOptions = {}): string {
  const blockRemoteImages = options.blockRemoteImages ?? true;

  const sanitized = sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: ALLOWED_ATTRIBUTES,
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    allowedStyles: options.allowStyles === false
      ? {}
      : {
          '*': {
            color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i, /^[a-z]+$/i],
            'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i, /^[a-z]+$/i],
            'font-size': [/^\d{1,2}(\.\d)?(px|pt|em|rem|%)$/],
            'font-weight': [/^(normal|bold|[1-9]00)$/],
            'font-family': [/^[\w\s,'"-]+$/],
            'text-align': [/^(left|right|center|justify)$/],
            'text-decoration': [/^(none|underline|line-through)$/],
            padding: [/^[\d\s.]+(px|em|rem|%)?$/],
            margin: [/^[\d\s.]+(px|em|rem|%)?$/],
            width: [/^\d{1,4}(px|%)$/],
            'max-width': [/^\d{1,4}(px|%)$/],
            'border-collapse': [/^(collapse|separate)$/],
          },
        },
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          target: '_blank',
          rel: 'noopener noreferrer nofollow',
        },
      }),
      img: (_tagName, attribs) =>
        blockRemoteImages ? rewriteRemoteImage(attribs) : { tagName: 'img', attribs },
    },
    exclusiveFilter: (frame) =>
      ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button'].includes(frame.tag),
  });

  return sanitized;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Wrap sanitized HTML in a minimal document with a restrictive CSP. */
export function buildEmailDocument(body: string, options: { allowRemoteImages: boolean }): string {
  const imgSources = options.allowRemoteImages ? "'self' data: https: http:" : 'data:';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${imgSources}; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" />
<style>
  :root { color-scheme: light dark; }
  html, body { margin: 0; padding: 0; background: transparent; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Helvetica, Arial, sans-serif;
    font-size: 15px; line-height: 1.6; color: #202124; word-break: break-word;
    padding: 4px 2px 12px;
  }
  a { color: #1a73e8; }
  img { max-width: 100%; height: auto; }
  table { max-width: 100%; }
  pre { white-space: pre-wrap; }
  @media (prefers-color-scheme: dark) {
    body { color: #f1f3f4; }
    a { color: #8ab4f8; }
  }
</style>
</head>
<body>${body}</body>
</html>`;
}
