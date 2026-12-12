import { Bookmark, BookmarkX, ExternalLink } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiRequestError, type Thread } from '../lib/api';
import { rowHeightFor } from '../lib/use-virtual-window';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ActionMenu, type MenuAction } from '../components/ActionMenu';
import { ConversationRow } from '../components/ConversationRow';
import { EmptyState, ErrorState, ConversationSkeleton } from '../components/States';
import { PageHeader, HeaderAction } from '../components/PageHeader';

export function SavedPage() {
  const { me } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<Thread | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);

  const rowHeight = rowHeightFor(me?.settings.density, me?.settings.textSize);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.saved.list();
      setItems(response.items);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : 'Could not load saved items.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const unsave = async (thread: Thread) => {
    try {
      await api.saved.toggle(thread.id);
      setItems((current) => current.filter((item) => item.id !== thread.id));
      toast({ title: 'Removed from saved', tone: 'success' });
    } catch (caught) {
      toast({ title: 'Could not unsave', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    }
  };

  const menuActions: MenuAction[] = menuFor
    ? [
        {
          label: 'Open conversation',
          icon: <ExternalLink size={15} />,
          onSelect: () => navigate(`/t/${menuFor.id}`, { state: { from: '/saved' } }),
        },
        {
          label: 'Remove from saved',
          icon: <BookmarkX size={15} />,
          destructive: true,
          onSelect: () => void unsave(menuFor),
        },
      ]
    : [];

  return (
    <div className="relative h-full">
      <PageHeader
        title="Saved"
        subtitle={items.length > 0 ? `${items.length} kept for later` : 'For later'}
        logo
        actions={
          <HeaderAction label="Back to inbox" onClick={() => navigate('/')}>
            <Bookmark size={18} aria-hidden />
          </HeaderAction>
        }
      />

      <div className="page-scroll">
        <div className="mx-auto w-full max-w-2xl px-2.5">
          {loading ? (
            <ConversationSkeleton rows={4} />
          ) : error ? (
            <div className="card">
              <ErrorState message={error} onRetry={() => void load()} />
            </div>
          ) : items.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<Bookmark size={22} aria-hidden />}
                title="Nothing saved yet"
                description="Save a newsletter or an important conversation from Updates or the reader to find it here."
                action={{ label: 'Browse Updates', onClick: () => navigate('/updates') }}
                secondary={{ label: 'Back to inbox', onClick: () => navigate('/') }}
              />
            </div>
          ) : (
            <>
              <div className="card p-1" style={{ ['--list-row-height' as string]: `${rowHeight}px` }}>
                {items.map((thread) => (
                  <ConversationRow
                    key={thread.id}
                    thread={thread}
                    active={false}
                    height={rowHeight}
                    onClick={() => navigate(`/t/${thread.id}`, { state: { from: '/saved' } })}
                    onMenu={(position) => {
                      setMenuFor(thread);
                      setMenuPosition(position);
                    }}
                  />
                ))}
              </div>
              <p className="px-2 py-4 text-center text-[0.6875rem] leading-relaxed text-ink2">
                Mmails keeps a reference to the conversation, not a copy of the message body.
              </p>
            </>
          )}
          <div className="h-4" aria-hidden />
        </div>
      </div>

      <ActionMenu
        position={menuPosition}
        actions={menuActions}
        onClose={() => {
          setMenuPosition(null);
          setMenuFor(null);
        }}
        label="Saved conversation actions"
      />
    </div>
  );
}
