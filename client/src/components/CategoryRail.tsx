import type { Category } from '../lib/api';
import { CATEGORY_META } from '../lib/categories';
import type { Settings } from '../lib/api';

export function CategoryRail({
  active,
  onChange,
  counts,
  settings,
}: {
  active: Category;
  onChange: (category: Category) => void;
  counts: Record<Category, { unread: number; total: number }>;
  settings: Settings;
}) {
  const order = settings.categoryOrder.filter((category) => settings.categoryVisibility[category]);

  return (
    <div className="no-scrollbar -mx-4 flex gap-5 overflow-x-auto border-b border-line px-4 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
      {order.map((category) => {
        const meta = CATEGORY_META[category];
        const isActive = category === active;
        const unread = settings.showUnreadCounts ? counts[category]?.unread ?? 0 : 0;

        return (
          <button
            key={category}
            type="button"
            onClick={() => onChange(category)}
            aria-pressed={isActive}
            className={`relative shrink-0 border-b-2 pb-2.5 pt-1 text-[12.5px] transition-colors duration-150 ${
              isActive
                ? 'border-ink font-medium text-ink'
                : 'border-transparent text-ink2 hover:text-ink'
            }`}
          >
            <span>{meta.label}</span>
            {unread > 0 ? (
              <span
                className={`ml-1.5 text-[10.5px] tabular-nums ${isActive ? 'text-ink2' : 'text-ink3'}`}
                aria-label={`${unread} unread`}
              >
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
