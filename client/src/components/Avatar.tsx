import { useEffect, useMemo, useState } from 'react';
import { initials } from '../lib/format';
import {
  emailDomain,
  registrableDomain,
  rememberLogoResult,
  senderLogoUrl,
} from '../lib/sender-logos';

const SIZES = {
  xs: 28,
  sm: 36,
  md: 40,
  lg: 48,
  story: 46,
  xl: 84,
} as const;

const TONES = [
  'linear-gradient(150deg,#147a80,#1a4f9c)',
  'linear-gradient(150deg,#1f7a68,#0d4f5e)',
  'linear-gradient(150deg,#8a4a2f,#5b2435)',
  'linear-gradient(150deg,#3c4f9a,#22305e)',
  'linear-gradient(150deg,#7a3b68,#3e1f4d)',
  'linear-gradient(150deg,#5d6b2f,#2f4220)',
  'linear-gradient(150deg,#2d6f8f,#173c63)',
  'linear-gradient(150deg,#8a5a1f,#543214)',
] as const;

function toneFor(seed: string | null | undefined): string {
  if (!seed) return TONES[0];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return TONES[hash % TONES.length]!;
}

export function Avatar({
  name,
  email,
  src,
  size = 'sm',
  tone = 'auto',
  className = '',
}: {
  name: string | null;
  email: string | null;
  src?: string | null;
  size?: keyof typeof SIZES;
  tone?: 'auto' | 'brand' | 'neutral';
  className?: string;
}) {
  const label = initials(name, email);
  const pixels = SIZES[size];
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    setFailedUrl(null);
    setLogoUrl(senderLogoUrl(email));
  }, [email]);

  // Re-read the opt-in preference when it changes in Settings.
  useEffect(() => {
    const onChange = () => setLogoUrl(senderLogoUrl(email));
    window.addEventListener('mmails:sender-logos', onChange);
    return () => window.removeEventListener('mmails:sender-logos', onChange);
  }, [email]);

  const showLogo = Boolean(logoUrl && failedUrl !== logoUrl && !src);
  const domain = useMemo(() => {
    const value = emailDomain(email);
    return value ? registrableDomain(value) : null;
  }, [email]);

  const background =
    tone === 'brand'
      ? TONES[0]
      : tone === 'neutral'
        ? undefined
        : toneFor(domain ?? email ?? name);

  return (
    <span
      className={`avatar ${className}`}
      style={{ width: pixels, height: pixels, fontSize: Math.max(10, Math.round(pixels * 0.32)) }}
      aria-hidden
      title={domain ?? undefined}
    >
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
      ) : showLogo ? (
        <img
          src={logoUrl!}
          alt=""
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
          loading="lazy"
          onLoad={() => rememberLogoResult(email, true)}
          onError={() => {
            rememberLogoResult(email, false);
            setFailedUrl(logoUrl);
          }}
        />
      ) : (
        <span
          className="grid h-full w-full place-items-center text-white"
          style={background ? { background } : undefined}
        >
          {label}
        </span>
      )}
    </span>
  );
}
