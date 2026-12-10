import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CheckCheck,
  ExternalLink,
  MessageSquare,
  Paperclip,
  Plus,
  Send,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import {
  fetchSignedPrivateDownloadUrl,
  uploadSignedCloudinaryAsset,
} from '../../lib/cloudinaryClient.ts';
import { formatNotificationCategory, formatThreadStatus } from '../../lib/formatLabels.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StateBlock } from '../../components/ui/StateBlock.tsx';
import { StatusBadge, type StatusTone } from '../../components/ui/StatusBadge.tsx';
import {
  FeedbackBanner,
  INPUT_CLASS,
  PageHeader,
  SectionCard,
  TEXTAREA_CLASS,
} from '../../components/ui/FormControls.tsx';

interface NotificationItem {
  id: string;
  category: string;
  title: string;
  body: string;
  link_path: string | null;
  read_at: string | null;
  created_at: string;
}

interface SupportThread {
  id: string;
  buyer_user_id: string;
  subject: string;
  status: 'open' | 'awaiting_buyer' | 'resolved';
  last_message_at: string;
  created_at: string;
}

interface SupportMessage {
  id: string;
  thread_id: string;
  sender_kind: 'buyer' | 'staff';
  body: string;
  cloudinary_public_id: string | null;
  cloudinary_resource_type: string | null;
  original_filename: string | null;
  created_at: string;
}

function categoryTone(cat: string): StatusTone {
  if (cat === 'kyb' || cat === 'payment') return 'success';
  if (cat === 'chat' || cat === 'shipment') return 'info';
  if (cat === 'warranty' || cat === 'governance') return 'warning';
  return 'neutral';
}

export const DealerNotificationsPage: React.FC = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busy, setBusy] = useState(false);

  const { data: items = [], isLoading } = useQuery<NotificationItem[]>({
    queryKey: ['dealer-notifications', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data } = await supabase
        .from('notifications')
        .select('id, category, title, body, link_path, read_at, created_at')
        .order('created_at', { ascending: false })
        .limit(60);
      return (data ?? []) as NotificationItem[];
    },
  });

  const unreadCount = items.filter((i) => !i.read_at).length;
  const visible = filter === 'unread' ? items.filter((i) => !i.read_at) : items;

  const handleMarkRead = async (id: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id);
    await queryClient.invalidateQueries({ queryKey: ['dealer-notifications'] });
    await queryClient.invalidateQueries({ queryKey: ['dealer-unread-notifications-count'] });
  };

  const handleMarkAllRead = async () => {
    const supabase = getSupabaseClient();
    if (!supabase || !user || unreadCount === 0) return;
    setBusy(true);
    await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .is('read_at', null);
    setBusy(false);
    await queryClient.invalidateQueries({ queryKey: ['dealer-notifications'] });
    await queryClient.invalidateQueries({ queryKey: ['dealer-unread-notifications-count'] });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Notifications"
        subtitle="Account updates, verification results, payment confirmations, and direct messages."
        actions={
          <>
            <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  filter === 'all' ? 'bg-surface-subtle text-ink' : 'text-ink-muted'
                }`}
              >
                All ({items.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('unread')}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                  filter === 'unread' ? 'bg-surface-subtle text-ink' : 'text-ink-muted'
                }`}
              >
                Unread ({unreadCount})
              </button>
            </div>
            {unreadCount > 0 && (
              <Button size="sm" variant="secondary" loading={busy} onClick={() => void handleMarkAllRead()}>
                <CheckCheck className="h-3.5 w-3.5" />
                <span>Mark All Read</span>
              </Button>
            )}
          </>
        }
      />

      {isLoading ? (
        <StateBlock mode="loading" title="Loading notifications" />
      ) : visible.length === 0 ? (
        <StateBlock
          mode="empty"
          title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'}
          description="Verification updates, payment confirmations, pickup PINs, and messages from our team will appear here."
        />
      ) : (
        <div className="divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
          {visible.map((item) => (
            <div
              key={item.id}
              className={`flex flex-col justify-between gap-3 p-5 sm:flex-row sm:items-start ${
                !item.read_at ? 'bg-tint/35' : ''
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  {!item.read_at && <span className="h-2 w-2 rounded-full bg-accent" aria-label="Unread" />}
                  <StatusBadge tone={categoryTone(item.category)}>
                    {formatNotificationCategory(item.category)}
                  </StatusBadge>
                  <span className="text-sm font-semibold text-ink">{item.title}</span>
                </div>
                <p className="text-sm leading-relaxed text-ink-muted">{item.body}</p>
                <div className="text-xs text-ink-muted">
                  {new Date(item.created_at).toLocaleString('en-NG')}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {item.link_path && (
                  <Link to={item.link_path} onClick={() => !item.read_at && void handleMarkRead(item.id)}>
                    <Button size="sm" variant="secondary">
                      Open
                    </Button>
                  </Link>
                )}
                {!item.read_at && (
                  <Button size="sm" variant="ghost" onClick={() => void handleMarkRead(item.id)}>
                    Mark Read
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const DealerMessagesPage: React.FC = () => {
  const { user, organization } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [newMode, setNewMode] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newFirstMsg, setNewFirstMsg] = useState('');
  const [replyText, setReplyText] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data: threads = [], isLoading: threadsLoading } = useQuery<SupportThread[]>({
    queryKey: ['dealer-support-threads', user?.id],
    enabled: Boolean(user?.id),
    refetchInterval: 20_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data } = await supabase
        .from('support_threads')
        .select('id, buyer_user_id, subject, status, last_message_at, created_at')
        .order('last_message_at', { ascending: false });
      return (data ?? []) as SupportThread[];
    },
  });

  const activeThreadId = searchParams.get('thread') || threads[0]?.id || null;
  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  const { data: messages = [], isLoading: msgsLoading } = useQuery<SupportMessage[]>({
    queryKey: ['dealer-support-messages', activeThread?.id],
    enabled: Boolean(activeThread?.id),
    refetchInterval: 15_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase || !activeThread) return [];
      const { data } = await supabase
        .from('support_messages')
        .select('id, thread_id, sender_kind, body, cloudinary_public_id, cloudinary_resource_type, original_filename, created_at')
        .eq('thread_id', activeThread.id)
        .order('created_at', { ascending: true });
      return (data ?? []) as SupportMessage[];
    },
  });

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !user || !newSubject.trim()) return;
    setSending(true);
    setError(null);
    try {
      const { data: created, error: thrErr } = await supabase
        .from('support_threads')
        .insert({
          buyer_user_id: user.id,
          organization_id: organization?.id ?? null,
          subject: newSubject.trim(),
          status: 'open',
          created_by: user.id,
        })
        .select('id')
        .single();

      if (thrErr || !created) throw new Error(thrErr?.message ?? 'Could not create conversation.');

      let assetMeta: {
        cloudinary_public_id?: string;
        cloudinary_resource_type?: 'image' | 'raw' | 'video';
        original_filename?: string;
        mime_type?: string;
      } = {};

      if (attachment) {
        const up = await uploadSignedCloudinaryAsset({
          purpose: 'chat_attachment',
          recordId: created.id,
          file: attachment,
        });
        assetMeta = {
          cloudinary_public_id: up.publicId,
          cloudinary_resource_type: up.resourceType,
          original_filename: up.originalFilename,
          mime_type: attachment.type || undefined,
        };
      }

      if (newFirstMsg.trim() || assetMeta.cloudinary_public_id) {
        const { error: msgErr } = await supabase.from('support_messages').insert({
          thread_id: created.id,
          sender_user_id: user.id,
          sender_kind: 'buyer',
          body: newFirstMsg.trim(),
          ...assetMeta,
        });
        if (msgErr) throw new Error(msgErr.message);
      }

      setNewSubject('');
      setNewFirstMsg('');
      setAttachment(null);
      setNewMode(false);
      setSearchParams({ thread: created.id });
      await queryClient.invalidateQueries({ queryKey: ['dealer-support-threads'] });
      await queryClient.invalidateQueries({ queryKey: ['dealer-support-messages', created.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !user || !activeThread) return;
    if (!replyText.trim() && !attachment) return;

    setSending(true);
    setError(null);
    try {
      let assetMeta: {
        cloudinary_public_id?: string;
        cloudinary_resource_type?: 'image' | 'raw' | 'video';
        original_filename?: string;
        mime_type?: string;
      } = {};

      if (attachment) {
        const up = await uploadSignedCloudinaryAsset({
          purpose: 'chat_attachment',
          recordId: activeThread.id,
          file: attachment,
        });
        assetMeta = {
          cloudinary_public_id: up.publicId,
          cloudinary_resource_type: up.resourceType,
          original_filename: up.originalFilename,
          mime_type: attachment.type || undefined,
        };
      }

      const { error: msgErr } = await supabase.from('support_messages').insert({
        thread_id: activeThread.id,
        sender_user_id: user.id,
        sender_kind: 'buyer',
        body: replyText.trim(),
        ...assetMeta,
      });
      if (msgErr) throw new Error(msgErr.message);

      setReplyText('');
      setAttachment(null);
      await queryClient.invalidateQueries({ queryKey: ['dealer-support-messages', activeThread.id] });
      await queryClient.invalidateQueries({ queryKey: ['dealer-support-threads'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSending(false);
    }
  };

  const handleOpenAttachment = async (messageId: string) => {
    setError(null);
    try {
      const res = await fetchSignedPrivateDownloadUrl({
        table: 'support_messages',
        recordId: messageId,
      });
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open attachment.');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Messages"
        subtitle="Direct chat with our wholesale support team. Attach photos, videos (up to 50 MB), PDFs, or spreadsheets."
        actions={
          <Button size="sm" onClick={() => setNewMode((v) => !v)}>
            <Plus className="h-4 w-4" />
            <span>{newMode ? 'Cancel' : 'New Message'}</span>
          </Button>
        }
      />

      {error && <FeedbackBanner tone="error">{error}</FeedbackBanner>}

      {newMode && (
        <SectionCard title="New Conversation">
          <form onSubmit={handleCreateThread} className="space-y-4">
            <input
              type="text"
              required
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              placeholder="Subject (e.g., Bulk pricing inquiry, CAC review, Payment check)"
              className={INPUT_CLASS}
            />
            <textarea
              rows={3}
              value={newFirstMsg}
              onChange={(e) => setNewFirstMsg(e.target.value)}
              placeholder="Write your message..."
              className={TEXTAREA_CLASS}
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line-strong bg-surface-soft px-3 py-2 text-xs font-medium text-ink transition-colors hover:border-accent">
                <Paperclip className="h-4 w-4 text-accent" />
                <span>{attachment ? attachment.name : 'Attach photo, video, PDF, or CSV'}</span>
                <input
                  type="file"
                  accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf,.csv,.xls,.xlsx"
                  onChange={(e) => setAttachment(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
              </label>
              <Button type="submit" loading={sending}>
                <Send className="h-4 w-4" />
                <span>Send Message</span>
              </Button>
            </div>
          </form>
        </SectionCard>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:col-span-4">
          <div className="border-b border-line px-4 py-3.5 text-xs font-semibold text-ink-muted">
            Conversations ({threads.length})
          </div>
          {threadsLoading ? (
            <div className="p-5 text-sm text-ink-muted">Loading conversations...</div>
          ) : threads.length === 0 ? (
            <div className="p-8 text-center text-sm text-ink-muted">
              <MessageSquare className="mx-auto h-6 w-6 text-ink-muted" />
              <p className="mt-2">No conversations yet. Click New Message to start one.</p>
            </div>
          ) : (
            <div className="max-h-[540px] divide-y divide-line overflow-y-auto">
              {threads.map((t) => {
                const selected = t.id === activeThread?.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSearchParams({ thread: t.id })}
                    className={`w-full px-4 py-3.5 text-left transition-colors ${
                      selected ? 'bg-tint/50' : 'hover:bg-surface-soft'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-ink">{t.subject}</span>
                      <StatusBadge tone={t.status === 'resolved' ? 'neutral' : 'info'}>
                        {formatThreadStatus(t.status)}
                      </StatusBadge>
                    </div>
                    <div className="mt-1 text-xs text-ink-muted">
                      Updated {new Date(t.last_message_at).toLocaleString('en-NG')}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card lg:col-span-8">
          {!activeThread ? (
            <div className="flex flex-1 flex-col items-center justify-center p-12 text-center text-sm text-ink-muted">
              <Bell className="h-7 w-7 text-ink-muted" />
              <p className="mt-2">Select a conversation or start a new message.</p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-line px-5 py-4">
                <div>
                  <h2 className="text-base font-semibold text-ink">{activeThread.subject}</h2>
                  <div className="text-xs text-ink-muted">MyElectrade Wholesale Support</div>
                </div>
                <StatusBadge tone={activeThread.status === 'resolved' ? 'neutral' : 'info'}>
                  {formatThreadStatus(activeThread.status)}
                </StatusBadge>
              </div>

              <div className="max-h-[400px] flex-1 space-y-3 overflow-y-auto p-5">
                {msgsLoading ? (
                  <p className="text-sm text-ink-muted">Loading messages...</p>
                ) : messages.length === 0 ? (
                  <p className="text-sm text-ink-muted">No messages in this thread yet.</p>
                ) : (
                  messages.map((m) => {
                    const isMe = m.sender_kind === 'buyer';
                    return (
                      <div key={m.id} className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[82%] rounded-xl border px-4 py-3 ${
                            isMe
                              ? 'border-line-strong bg-surface-soft text-ink'
                              : 'border-accent/30 bg-tint/50 text-ink'
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-4 text-xs font-medium text-ink-muted">
                            <span>{isMe ? 'You' : 'MyElectrade Team'}</span>
                            <span>
                              {new Date(m.created_at).toLocaleTimeString('en-NG', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          {m.body && <p className="whitespace-pre-line text-sm leading-relaxed">{m.body}</p>}
                          {m.cloudinary_public_id && (
                            <button
                              type="button"
                              onClick={() => void handleOpenAttachment(m.id)}
                              className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-accent hover:underline"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>{m.original_filename || 'View Attachment'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleSendReply} className="space-y-3 border-t border-line bg-surface-soft/50 p-4">
                <textarea
                  rows={2}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a reply..."
                  className={TEXTAREA_CLASS}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent">
                    <Paperclip className="h-3.5 w-3.5 text-accent" />
                    <span>{attachment ? attachment.name : 'Attach photo, video, PDF, or CSV'}</span>
                    <input
                      type="file"
                      accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf,.csv,.xls,.xlsx"
                      onChange={(e) => setAttachment(e.target.files?.[0] ?? null)}
                      className="sr-only"
                    />
                  </label>
                  <Button type="submit" size="sm" loading={sending}>
                    <Send className="h-3.5 w-3.5" />
                    <span>Send Reply</span>
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
