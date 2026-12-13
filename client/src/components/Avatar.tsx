import { useEffect, useMemo, useState } from 'react';
import { initials } from '../lib/format';
import { brandIconSrc, resolveSenderBrand } from '../lib/icons';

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
  const [iconFailed, setIconFailed] = useState(false);

  // Local bunded icon library: resolved from the sender domain, offline.
  const brand = useMemo(() => (src ? null : resolveSenderBrand(email)), [email, src]);

  useEffect(() => {
    setIconFailed(false);
  }, [email]);

  const showBrand = Boolean(brand && !iconFailed && !src);
  const background =
    tone === 'brand' ? TONES[0] : tone === 'neutral' ? undefined : toneFor(email ?? name);

  return (
    <span
      className={`avatar ${showBrand ? 'avatar-brand' : ''} ${className}`}
      style={{ width: pixels, height: pixels, fontSize: Math.max(10, Math.round(pixels * 0.32)) }}
      aria-hidden
      title={brand?.title}
    >
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
      ) : showBrand && brand ? (
        <img
          src={brandIconSrc(brand)}
          alt=""
          className="h-full w-full object-contain"
          loading="lazy"
          decoding="async"
          width={pixels}
          height={pixels}
          onError={() => setIconFailed(true)}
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
