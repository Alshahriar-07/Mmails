import { ArrowLeft } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { Avatar } from './Avatar';
import { BrandMark } from './Brand';

export function PageHeader({
  title,
  subtitle,
  onBack,
  backLabel = 'Back',
  logo = false,
  avatar,
  actions,
  className = '',
}: {
  title: string;
  subtitle?: ReactNode;
  onBack?: () => void;
  backLabel?: string;
  logo?: boolean;
  avatar?: { name: string | null; email: string | null; src?: string | null };
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={`floating-header glass glass-refract-header ${className}`}>
      {onBack ? (
        <button type="button" onClick={onBack} className="header-icon" aria-label={backLabel} title={backLabel}>
          <ArrowLeft size={18} aria-hidden />
        </button>
      ) : logo ? (
        <BrandMark size={34} />
      ) : null}

      {avatar ? (
        <Avatar
          name={avatar.name}
          email={avatar.email}
          src={avatar.src}
          size="md"
          className="ml-0.5"
        />
      ) : null}

      <h1 className="min-w-0 flex-1 truncate px-1 text-[1.125rem] font-semibold leading-[1.15] text-ink">
        {title}
        {subtitle ? (
          <small className="mt-0.5 block truncate text-[0.6875rem] font-normal text-ink2">{subtitle}</small>
        ) : null}
      </h1>

      {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
    </header>
  );
}

export function HeaderAction({
  label,
  onClick,
  children,
  primary = false,
}: {
  label: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`header-icon ${primary ? 'header-icon-primary' : ''}`}
    >
      {children}
    </button>
  );
}
