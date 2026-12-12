import { Link } from 'react-router-dom';

export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <img
      src="/media/mmails-logo.png"
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-[10px] object-contain"
      style={{ width: size, height: size }}
      aria-hidden
    />
  );
}

export function Brand({
  to = '/',
  showTagline = false,
  size = 34,
}: {
  to?: string;
  showTagline?: boolean;
  size?: number;
}) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-2.5 focus-visible:outline-none"
      aria-label="Mmails home"
    >
      <BrandMark size={size} />
      <span className="flex flex-col leading-none">
        <span className="display-type text-[1.375rem] font-semibold text-ink">Mmails</span>
        {showTagline ? (
          <span className="mt-1 text-[0.625rem] font-medium uppercase tracking-[0.16em] text-ink3">
            Mail, considered
          </span>
        ) : null}
      </span>
    </Link>
  );
}
