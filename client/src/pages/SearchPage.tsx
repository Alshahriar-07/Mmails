import { Filter, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiRequestError, type Category, type Thread } from '../lib/api';
import { CATEGORY_META, CATEGORY_ORDER } from '../lib/categories';
import { rowHeightFor } from '../lib/use-virtual-window';
import { useAuth } from '../context/AuthContext';
import { Button, IconButton } from '../components/Button';
import { Input, Select } from '../components/Controls';
import { ConversationRow } from '../components/ConversationRow';
import { EmptyState, ErrorState, ConversationSkeleton } from '../components/States';
import { PageHeader } from '../components/PageHeader';

const RECENT_KEY = 'mmails:recent-searches';

function readRecent(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function SearchPage() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [sender, setSender] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const [unread, setUnread] = useState(false);
  const [hasAttachment, setHasAttachment] = useState(false);
  const [after, setAfter] = useState('');
  const [before, setBefore] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [results, setResults] = useState<Thread[] | null>(null);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ranQuery, setRanQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(readRecent);

  const rowHeight = rowHeightFor(me?.settings.density, me?.settings.textSize);

  const runSearch = useCallback(
    async (options: { pageToken?: string; append?: boolean; term?: string } = {}) => {
      const term = options.term ?? query;
      const hasFilters = Boolean(sender || category || unread || hasAttachment || after || before);
      if (!term.trim() && !hasFilters) {
        setError('Enter a search term or choose at least one filter.');
        return;
      }
      if (options.append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const response = await api.search({
          q: term,
          sender,
          category: category || undefined,
          unread: unread || undefined,
          hasAttachment: hasAttachment || undefined,
          after: after || undefined,
          before: before || undefined,
          pageToken: options.pageToken,
        });
        setResults((current) => (options.append && current ? [...current, ...response.items] : response.items));
        setNextPageToken(response.nextPageToken);
        setRanQuery(response.query);

        if (term.trim()) {
          const nextRecent = [term.trim(), ...readRecent().filter((item) => item !== term.trim())].slice(0, 6);
          setRecent(nextRecent);
          try {
            localStorage.setItem(RECENT_KEY, JSON.stringify(nextRecent));
          } catch {
            // Ignore storage failures.
          }
        }
      } catch (caught) {
        setError(
          caught instanceof ApiRequestError
            ? caught.message
            : 'Search failed. Check your connection and try again.',
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [query, sender, category, unread, hasAttachment, after, before],
  );

  useEffect(() => {
    const initial = searchParams.get('q');
    if (initial) void runSearch({ term: initial });
    // Only run once for a deep link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clearFilters = () => {
    setSender('');
    setCategory('');
    setUnread(false);
    setHasAttachment(false);
    setAfter('');
    setBefore('');
  };

  const activeFilterCount = useMemo(
    () => [sender, category, unread, hasAttachment, after, before].filter(Boolean).length,
    [sender, category, unread, hasAttachment, after, before],
  );

  return (
    <div className="relative h-full">
      <PageHeader
        title="Search"
        subtitle="Every message in Gmail"
        onBack={() => navigate(-1)}
        backLabel="Back"
        actions={
          <IconButton
            label={showFilters ? 'Hide filters' : 'Show filters'}
            onClick={() => setShowFilters((current) => !current)}
            className="relative"
          >
            <SlidersHorizontal size={18} aria-hidden />
            {activeFilterCount > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[0.5625rem] font-semibold text-accentcontrast">
                {activeFilterCount}
              </span>
            ) : null}
          </IconButton>
        }
      />

      <div className="page-scroll">
        <div className="mx-auto w-full max-w-2xl px-2.5">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void runSearch();
            }}
            className="card space-y-2 p-2"
          >
            <div className="flex items-center gap-1.5">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Sender, subject or keywords"
                aria-label="Search mail"
                type="search"
                enterKeyHint="search"
                autoFocus
                className="flex-1 border-transparent bg-transparent"
              />
              <Button type="submit" loading={loading} size="sm" className="shrink-0">
                Search
              </Button>
            </div>

            {showFilters ? (
              <div className="animate-rise space-y-3 rounded-[14px] border border-line bg-panel-soft p-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink2">From</span>
                    <Input
                      value={sender}
                      onChange={(event) => setSender(event.target.value)}
                      placeholder="name@example.com"
                      inputMode="email"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink2">Category</span>
                    <Select value={category} onChange={(event) => setCategory(event.target.value as Category | '')}>
                      <option value="">Any category</option>
                      {CATEGORY_ORDER.map((item) => (
                        <option key={item} value={item}>
                          {CATEGORY_META[item].label}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink2">After</span>
                    <Input type="date" value={after} onChange={(event) => setAfter(event.target.value)} />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink2">Before</span>
                    <Input type="date" value={before} onChange={(event) => setBefore(event.target.value)} />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setUnread((current) => !current)}
                    aria-pressed={unread}
                    className={`chip ${unread ? 'chip-active' : ''}`}
                  >
                    Unread only
                  </button>
                  <button
                    type="button"
                    onClick={() => setHasAttachment((current) => !current)}
                    aria-pressed={hasAttachment}
                    className={`chip ${hasAttachment ? 'chip-active' : ''}`}
                  >
                    Has attachment
                  </button>
                  {activeFilterCount > 0 ? (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="ml-auto min-h-11 rounded-full px-2 text-xs font-medium text-ink3 hover:text-ink"
                    >
                      Clear filters
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </form>

          {results === null && !loading && !error ? (
            <div className="mt-3">
              {recent.length > 0 ? (
                <div className="card p-3">
                  <p className="mb-1.5 px-1 text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-ink3">
                    Recent searches
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {recent.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => {
                          setQuery(term);
                          void runSearch({ term });
                        }}
                        className="chip"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="card">
                  <EmptyState
                    icon={<Filter size={22} aria-hidden />}
                    title="Search across your mail"
                    description="Try a sender, an address, words from a subject, or combine filters like “unread + has attachment”."
                  />
                </div>
              )}
            </div>
          ) : null}

          {loading ? <div className="mt-3"><ConversationSkeleton rows={5} /></div> : null}

          {error && !loading ? (
            <div className="card mt-3">
              <ErrorState title="Search did not run" message={error} onRetry={() => void runSearch()} />
            </div>
          ) : null}

          {results && !loading ? (
            <div className="mt-3">
              {results.length === 0 ? (
                <div className="card">
                  <EmptyState
                    title="No messages found"
                    description={`Nothing matched ${ranQuery ? `“${ranQuery}”` : 'these filters'}. Try removing a filter or checking the spelling.`}
                    action={{
                      label: 'Clear search',
                      onClick: () => {
                        setQuery('');
                        setResults(null);
                        clearFilters();
                      },
                    }}
                  />
                </div>
              ) : (
                <>
                  <p className="mb-1.5 px-2 text-[0.6875rem] text-ink3">
                    {results.length} result{results.length === 1 ? '' : 's'}
                  </p>
                  <div className="card p-1" style={{ ['--list-row-height' as string]: `${rowHeight}px` }}>
                    {results.map((thread) => (
                      <ConversationRow
                        key={thread.id}
                        thread={thread}
                        active={false}
                        height={rowHeight}
                        onClick={() =>
                          navigate(`/t/${thread.id}`, {
                            state: { from: `/search?${new URLSearchParams({ q: query }).toString()}` },
                          })
                        }
                      />
                    ))}
                  </div>
                  {nextPageToken ? (
                    <div className="mt-3 flex justify-center">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={loadingMore}
                        onClick={() => void runSearch({ pageToken: nextPageToken, append: true })}
                      >
                        More results
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          <div className="h-4" aria-hidden />
        </div>
      </div>
    </div>
  );
}
