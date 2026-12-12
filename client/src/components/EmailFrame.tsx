import { useCallback, useRef } from 'react';

export function EmailFrame({ documentHtml, title }: { documentHtml: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);

  const resize = useCallback(() => {
    const frame = ref.current;
    if (!frame) return;
    try {
      const body = frame.contentDocument?.body;
      const root = frame.contentDocument?.documentElement;
      if (!body || !root) return;
      const height = Math.max(body.scrollHeight, root.scrollHeight, 48);
      frame.style.height = `${Math.min(height + 12, 4200)}px`;
    } catch {
      // Cross-origin restrictions are not expected with our sandbox flags.
    }
  }, []);

  return (
    <iframe
      ref={ref}
      title={title}
      srcDoc={documentHtml}
      sandbox="allow-same-origin"
      referrerPolicy="no-referrer"
      onLoad={resize}
      className="email-frame block w-full"
      style={{ minHeight: 64 }}
    />
  );
}
