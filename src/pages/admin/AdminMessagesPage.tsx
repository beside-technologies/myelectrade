import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  UserRound,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import {
  fetchSignedPrivateDownloadUrl,
  uploadSignedCloudinaryAsset,
} from '../../lib/cloudinaryClient.ts';
import { sendTransactionalAlertEmail } from '../../lib/alertEmailClient.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge, type StatusTone } from '../../components/ui/StatusBadge.tsx';
import {
  FeedbackBanner,
  INPUT_CLASS,
  PageHeader,
  SectionCard,
  SELECT_CLASS,
  TEXTAREA_CLASS,
} from '../../components/ui/FormControls.tsx';
import { formatThreadStatus } from '../../lib/formatLabels.ts';

interface BuyerDirectoryRow {
  id: string;
  full_name: string | null;
  email: string;
  phone: string | null;
  account_type: string | null;
  organizations?: Array<{ id: string; legal_name: string; kyb_status: string }>;
}

interface AdminSupportThread {
  id: string;
  buyer_user_id: string;
  organization_id: string | null;
  subject: string;
  status: 'open' | 'awaiting_buyer' | 'resolved';
  last_message_at: string;
  created_at: string;
  buyer: {
    id: string;
    full_name: string | null;
    email: string;
    phone: string | null;
    account_type: string | null;
  } | null;
  organizations: {
    legal_name: string;
    kyb_status: string;
  } | null;
}

interface AdminSupportMessage {
  id: string;
  thread_id: string;
  sender_kind: 'buyer' | 'staff';
  body: string;
  cloudinary_public_id: string | null;
  cloudinary_resource_type: string | null;
  original_filename: string | null;
  created_at: string;
}

function threadStatusTone(status: AdminSupportThread['status']): StatusTone {
  if (status === 'open') return 'warning';
  if (status === 'awaiting_buyer') return 'info';
  return 'neutral';
}

export const AdminMessagesPage: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const canWrite =
    hasPermission('crm:support:reply') ||
    hasPermission('crm:dealer:write') ||
    hasPermission('orders:order:write') ||
    hasPermission('finance:payment:confirm');

  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'awaiting_buyer' | 'resolved'>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Proactive Admin Outreach Composer
  const initialBuyerParam = searchParams.get('buyer') ?? '';
  const [outreachOpen, setOutreachOpen] = useState(Boolean(initialBuyerParam));
  const [buyerSearch, setBuyerSearch] = useState('');
  const [selectedBuyerId, setSelectedBuyerId] = useState(initialBuyerParam);

  useEffect(() => {
    const paramBuyer = searchParams.get('buyer');
    if (paramBuyer) {
      setOutreachOpen(true);
      setSelectedBuyerId(paramBuyer);
    }
  }, [searchParams]);
  const [outreachSubject, setOutreachSubject] = useState('');
  const [outreachBody, setOutreachBody] = useState('');
  const [outreachFile, setOutreachFile] = useState<File | null>(null);
  const [sendEmailAlert, setSendEmailAlert] = useState(true);

  // Active thread reply
  const [replyText, setReplyText] = useState('');
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [replyEmailAlert, setReplyEmailAlert] = useState(true);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data: threads = [], isLoading: threadsLoading } = useQuery<AdminSupportThread[]>({
    queryKey: ['admin-support-threads'],
    refetchInterval: 20_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data } = await supabase
        .from('support_threads')
        .select(
          'id, buyer_user_id, organization_id, subject, status, last_message_at, created_at, buyer:profiles!buyer_user_id(id, full_name, email, phone, account_type), organizations(legal_name, kyb_status)'
        )
        .order('last_message_at', { ascending: false })
        .limit(100);
      return (data ?? []) as unknown as AdminSupportThread[];
    },
  });

  const { data: buyers = [] } = useQuery<BuyerDirectoryRow[]>({
    queryKey: ['admin-buyer-directory'],
    enabled: outreachOpen,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return [];
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, email, phone, account_type, organizations!owner_user_id(id, legal_name, kyb_status)')
        .order('created_at', { ascending: false })
        .limit(200);
      return (data ?? []) as unknown as BuyerDirectoryRow[];
    },
  });

  const filteredBuyers = useMemo(() => {
    const q = buyerSearch.trim().toLowerCase();
    if (!q) return buyers;
    return buyers.filter((b) => {
      const orgName = b.organizations?.[0]?.legal_name ?? '';
      return (
        (b.full_name ?? '').toLowerCase().includes(q) ||
        b.email.toLowerCase().includes(q) ||
        (b.phone ?? '').toLowerCase().includes(q) ||
        orgName.toLowerCase().includes(q)
      );
    });
  }, [buyers, buyerSearch]);

  const filteredThreads = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return threads.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        t.subject.toLowerCase().includes(q) ||
        (t.buyer?.full_name ?? '').toLowerCase().includes(q) ||
        (t.buyer?.email ?? '').toLowerCase().includes(q) ||
        (t.organizations?.legal_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [threads, statusFilter, searchTerm]);

  const activeThreadId = searchParams.get('thread') || filteredThreads[0]?.id || null;
  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  const { data: messages = [], isLoading: msgsLoading } = useQuery<AdminSupportMessage[]>({
    queryKey: ['admin-support-messages', activeThread?.id],
    enabled: Boolean(activeThread?.id),
    refetchInterval: 15_000,
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase || !activeThread) return [];
      const { data } = await supabase
        .from('support_messages')
        .select(
          'id, thread_id, sender_kind, body, cloudinary_public_id, cloudinary_resource_type, original_filename, created_at'
        )
        .eq('thread_id', activeThread.id)
        .order('created_at', { ascending: true });
      return (data ?? []) as AdminSupportMessage[];
    },
  });

  const handleStartOutreach = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !user || !selectedBuyerId || !outreachSubject.trim()) return;
    if (!outreachBody.trim() && !outreachFile) {
      setError('Enter a message or attach a media file before sending.');
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const targetBuyer = buyers.find((b) => b.id === selectedBuyerId);
      const orgId = targetBuyer?.organizations?.[0]?.id ?? null;

      const { data: created, error: thrErr } = await supabase
        .from('support_threads')
        .insert({
          buyer_user_id: selectedBuyerId,
          organization_id: orgId,
          subject: outreachSubject.trim(),
          status: 'awaiting_buyer',
          created_by: user.id,
        })
        .select('id')
        .single();

      if (thrErr || !created) {
        throw new Error(thrErr?.message ?? 'Unable to create outreach thread.');
      }

      let assetMeta: {
        cloudinary_public_id?: string;
        cloudinary_resource_type?: 'image' | 'raw' | 'video';
        original_filename?: string;
        mime_type?: string;
      } = {};

      if (outreachFile) {
        const up = await uploadSignedCloudinaryAsset({
          purpose: 'chat_attachment',
          recordId: created.id,
          file: outreachFile,
        });
        assetMeta = {
          cloudinary_public_id: up.publicId,
          cloudinary_resource_type: up.resourceType,
          original_filename: up.originalFilename,
          mime_type: outreachFile.type || undefined,
        };
      }

      const { error: msgErr } = await supabase.from('support_messages').insert({
        thread_id: created.id,
        sender_user_id: user.id,
        sender_kind: 'staff',
        body: outreachBody.trim(),
        ...assetMeta,
      });
      if (msgErr) throw new Error(msgErr.message);

      let emailSuffix = '';
      if (sendEmailAlert) {
        const emailRes = await sendTransactionalAlertEmail({
          recipientUserId: selectedBuyerId,
          templateKey: 'support_message',
          subject: `MyElectrade Desk: ${outreachSubject.trim()}`,
          badgeLabel: 'Direct Desk Message',
          heading: outreachSubject.trim(),
          message:
            outreachBody.trim() ||
            `Our wholesale desk shared an attachment (${assetMeta.original_filename ?? 'file'}) with your account.`,
          ctaLabel: 'Open Conversation',
          ctaPath: `/app/messages?thread=${created.id}`,
        });
        emailSuffix = emailRes.sent
          ? ' Branded email alert delivered.'
          : ' In-app alert delivered (email pending mail relay configuration).';
      }

      setSelectedBuyerId('');
      setBuyerSearch('');
      setOutreachSubject('');
      setOutreachBody('');
      setOutreachFile(null);
      setOutreachOpen(false);
      setSearchParams({ thread: created.id });
      setNotice(`Outreach sent to ${targetBuyer?.email ?? 'buyer'}.${emailSuffix}`);
      await queryClient.invalidateQueries({ queryKey: ['admin-support-threads'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-open-threads-count'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-support-messages', created.id] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send outreach message.');
    } finally {
      setBusy(false);
    }
  };

  const handleStaffReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !user || !activeThread) return;
    if (!replyText.trim() && !replyFile) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      let assetMeta: {
        cloudinary_public_id?: string;
        cloudinary_resource_type?: 'image' | 'raw' | 'video';
        original_filename?: string;
        mime_type?: string;
      } = {};

      if (replyFile) {
        const up = await uploadSignedCloudinaryAsset({
          purpose: 'chat_attachment',
          recordId: activeThread.id,
          file: replyFile,
        });
        assetMeta = {
          cloudinary_public_id: up.publicId,
          cloudinary_resource_type: up.resourceType,
          original_filename: up.originalFilename,
          mime_type: replyFile.type || undefined,
        };
      }

      const { error: msgErr } = await supabase.from('support_messages').insert({
        thread_id: activeThread.id,
        sender_user_id: user.id,
        sender_kind: 'staff',
        body: replyText.trim(),
        ...assetMeta,
      });
      if (msgErr) throw new Error(msgErr.message);

      let emailSuffix = '';
      if (replyEmailAlert) {
        const emailRes = await sendTransactionalAlertEmail({
          recipientUserId: activeThread.buyer_user_id,
          templateKey: 'support_message',
          subject: `Reply from MyElectrade Desk: ${activeThread.subject}`,
          badgeLabel: 'Desk Reply',
          heading: activeThread.subject,
          message:
            replyText.trim() ||
            `Our team uploaded an attachment (${assetMeta.original_filename ?? 'file'}) in your support conversation.`,
          ctaLabel: 'View Reply',
          ctaPath: `/app/messages?thread=${activeThread.id}`,
        });
        emailSuffix = emailRes.sent ? ' Email alert sent.' : '';
      }

      setReplyText('');
      setReplyFile(null);
      setNotice(`Reply posted and buyer notified in-app.${emailSuffix}`);
      await queryClient.invalidateQueries({ queryKey: ['admin-support-messages', activeThread.id] });
      await queryClient.invalidateQueries({ queryKey: ['admin-support-threads'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-open-threads-count'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (nextStatus: AdminSupportThread['status']) => {
    const supabase = getSupabaseClient();
    if (!supabase || !activeThread) return;
    setError(null);
    const { error: updErr } = await supabase
      .from('support_threads')
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', activeThread.id);
    if (updErr) {
      setError(updErr.message);
    } else {
      await queryClient.invalidateQueries({ queryKey: ['admin-support-threads'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-open-threads-count'] });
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
      setError(err instanceof Error ? err.message : 'Unable to open signed attachment.');
    }
  };

  const openCount = threads.filter((t) => t.status === 'open').length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title={`Support Inbox (${openCount} Open)`}
        subtitle="Reply to buyer messages or reach out directly with photos, videos (up to 50 MB), PDFs, or stock sheets."
        actions={
          canWrite ? (
            <Button size="sm" onClick={() => setOutreachOpen((v) => !v)}>
              <Plus className="h-4 w-4" />
              <span>{outreachOpen ? 'Close Composer' : 'Message a Buyer'}</span>
            </Button>
          ) : undefined
        }
      />

      {notice && <FeedbackBanner tone="success">{notice}</FeedbackBanner>}
      {error && <FeedbackBanner tone="error">{error}</FeedbackBanner>}

      {/* Proactive Admin Outreach Composer */}
      {outreachOpen && canWrite && (
        <SectionCard title="Start a Conversation With a Buyer">
          <form onSubmit={handleStartOutreach} className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
                <input
                  type="text"
                  value={buyerSearch}
                  onChange={(e) => setBuyerSearch(e.target.value)}
                  placeholder="Filter buyers by name, email, or business..."
                  className={`${INPUT_CLASS} pl-9`}
                />
              </div>
              <select
                required
                value={selectedBuyerId}
                onChange={(e) => setSelectedBuyerId(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">Select Recipient ({filteredBuyers.length})</option>
                {filteredBuyers.map((b) => {
                  const orgLabel = b.organizations?.[0]?.legal_name
                    ? ` · ${b.organizations[0].legal_name}`
                    : '';
                  return (
                    <option key={b.id} value={b.id}>
                      {(b.full_name || 'Buyer') + ` (${b.email})${orgLabel}`}
                    </option>
                  );
                })}
              </select>
            </div>

            <input
              type="text"
              required
              value={outreachSubject}
              onChange={(e) => setOutreachSubject(e.target.value)}
              placeholder="Subject (e.g., New iPhone 15 Pro stock arrived, CAC follow-up)"
              className={INPUT_CLASS}
            />

            <textarea
              rows={3}
              value={outreachBody}
              onChange={(e) => setOutreachBody(e.target.value)}
              placeholder="Write your message..."
              className={TEXTAREA_CLASS}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line-strong bg-surface-soft px-3 py-2 text-xs font-medium text-ink transition-colors hover:border-accent">
                  <Paperclip className="h-4 w-4 text-accent" />
                  <span>{outreachFile ? outreachFile.name : 'Attach photo, video, PDF, or CSV'}</span>
                  <input
                    type="file"
                    accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf,.csv,.xls,.xlsx"
                    onChange={(e) => setOutreachFile(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={sendEmailAlert}
                    onChange={(e) => setSendEmailAlert(e.target.checked)}
                    className="rounded border-line-strong"
                  />
                  <span>Also send email alert</span>
                </label>
              </div>
              <Button type="submit" loading={busy}>
                <Send className="h-4 w-4" />
                <span>Send Message</span>
              </Button>
            </div>
          </form>
        </SectionCard>
      )}

      {/* Search & Status Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[240px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-ink-muted" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by subject, buyer, or company..."
            className="w-full rounded-brand border border-line bg-surface py-2 pl-8 pr-3 text-xs"
          />
        </div>
        <div className="inline-flex rounded-brand border border-line bg-surface-soft p-0.5 text-xs">
          {(['all', 'open', 'awaiting_buyer', 'resolved'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`rounded-[8px] px-3 py-1 font-semibold capitalize ${
                statusFilter === tab ? 'bg-surface text-ink shadow-sm' : 'text-ink-muted'
              }`}
            >
              {tab.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Inbox Split Pane */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="rounded-brand border border-line bg-surface lg:col-span-4">
          <div className="border-b border-line px-4 py-3 text-xs font-bold uppercase tracking-wider text-ink-muted">
            Conversations ({filteredThreads.length})
          </div>
          {threadsLoading ? (
            <div className="p-4 text-xs text-ink-muted">Loading support threads...</div>
          ) : filteredThreads.length === 0 ? (
            <div className="p-6 text-center text-xs text-ink-muted">
              <MessageSquare className="mx-auto h-6 w-6 text-ink-muted" />
              <p className="mt-2">No conversations match this filter.</p>
            </div>
          ) : (
            <div className="max-h-[540px] divide-y divide-line overflow-y-auto">
              {filteredThreads.map((t) => {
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
                      <span className="truncate text-sm font-bold text-ink">{t.subject}</span>
                      <StatusBadge tone={threadStatusTone(t.status)}>
                        {formatThreadStatus(t.status)}
                      </StatusBadge>
                    </div>
                    <div className="mt-1 truncate text-xs text-ink-muted">
                      {t.buyer?.full_name || t.buyer?.email || 'Buyer'}
                      {t.organizations?.legal_name ? ` · ${t.organizations.legal_name}` : ''}
                    </div>
                    <div className="mt-1 font-mono-tabular text-[11px] text-ink-muted">
                      {new Date(t.last_message_at).toLocaleString('en-NG')}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-col rounded-brand border border-line bg-surface lg:col-span-8">
          {!activeThread ? (
            <div className="flex flex-1 flex-col items-center justify-center p-10 text-center text-xs text-ink-muted">
              <MessageSquare className="h-7 w-7 text-ink-muted" />
              <p className="mt-2">Select a conversation on the left or reach out to a buyer.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                <div>
                  <h2 className="text-sm font-bold text-ink">{activeThread.subject}</h2>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <UserRound className="h-3 w-3" />
                      {activeThread.buyer?.full_name || 'Buyer'} ({activeThread.buyer?.email})
                    </span>
                    {activeThread.buyer?.phone && <span>· {activeThread.buyer.phone}</span>}
                    {activeThread.organizations?.legal_name && (
                      <span>· {activeThread.organizations.legal_name}</span>
                    )}
                  </div>
                </div>
                {canWrite && (
                  <select
                    value={activeThread.status}
                    onChange={(e) =>
                      void handleStatusChange(e.target.value as AdminSupportThread['status'])
                    }
                    className="rounded-brand border border-line-strong bg-surface-soft px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="open">Open (Needs Staff)</option>
                    <option value="awaiting_buyer">Awaiting Buyer</option>
                    <option value="resolved">Resolved</option>
                  </select>
                )}
              </div>

              <div className="max-h-[400px] flex-1 space-y-3 overflow-y-auto p-5">
                {msgsLoading ? (
                  <p className="text-xs text-ink-muted">Loading messages...</p>
                ) : messages.length === 0 ? (
                  <p className="text-xs text-ink-muted">No messages yet.</p>
                ) : (
                  messages.map((m) => {
                    const isStaff = m.sender_kind === 'staff';
                    return (
                      <div key={m.id} className={`flex ${isStaff ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[82%] rounded-brand border px-4 py-3 text-sm ${
                            isStaff
                              ? 'border-accent/40 bg-tint/50 text-ink'
                              : 'border-line-strong bg-surface-soft text-ink'
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-4 text-[11px] font-semibold text-ink-muted">
                            <span>{isStaff ? 'MyElectrade Desk' : activeThread.buyer?.full_name || 'Buyer'}</span>
                            <span className="font-mono-tabular">
                              {new Date(m.created_at).toLocaleTimeString('en-NG', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          {m.body && <p className="whitespace-pre-line text-xs leading-relaxed">{m.body}</p>}
                          {m.cloudinary_public_id && (
                            <button
                              type="button"
                              onClick={() => void handleOpenAttachment(m.id)}
                              className="mt-2 inline-flex items-center gap-1.5 rounded border border-line-strong bg-surface px-2.5 py-1 text-xs font-semibold text-accent hover:underline"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>{m.original_filename || 'View Signed Attachment'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {canWrite && (
                <form onSubmit={handleStaffReply} className="space-y-2 border-t border-line p-4">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a staff reply..."
                    className="w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-xs"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink-muted">
                        <Paperclip className="h-4 w-4 text-accent" />
                        <span>{replyFile ? replyFile.name : 'Attach photo, video, PDF, or CSV'}</span>
                        <input
                          type="file"
                          accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf,.csv,.xls,.xlsx"
                          onChange={(e) => setReplyFile(e.target.files?.[0] ?? null)}
                          className="hidden"
                        />
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink">
                        <input
                          type="checkbox"
                          checked={replyEmailAlert}
                          onChange={(e) => setReplyEmailAlert(e.target.checked)}
                          className="rounded border-line-strong"
                        />
                        <span>Email alert</span>
                      </label>
                    </div>
                    <Button type="submit" size="sm" loading={busy}>
                      <Send className="h-3.5 w-3.5" />
                      <span>Send Staff Reply</span>
                    </Button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
