import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ExternalLink,
  FileSpreadsheet,
  MessageSquare,
  Search,
  SlidersHorizontal,
  UserMinus,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import { openPrintableClientStatement } from '../../lib/printableDocs.ts';
import { fetchSignedPrivateDownloadUrl } from '../../lib/cloudinaryClient.ts';
import { sendTransactionalAlertEmail } from '../../lib/alertEmailClient.ts';
import type { AccountType, KybStatus } from '../../lib/database.types.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import {
  FeedbackBanner,
  INPUT_CLASS,
  LABEL_CLASS,
  PageHeader,
  SectionCard,
  SELECT_CLASS,
  TabBar,
} from '../../components/ui/FormControls.tsx';
import {
  formatAccountType,
  formatDocumentType,
  formatKybStatus,
  formatRmaStatus,
  formatWaitlistStatus,
} from '../../lib/formatLabels.ts';

interface ClientProfileRow {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  account_type: AccountType;
  max_hold_units: number;
  max_open_unpaid_orders: number;
  hold_priority_suspended_until: string | null;
  assigned_rep_user_id: string | null;
  created_at: string;
  organizations?: Array<{
    id: string;
    legal_name: string;
    cac_number: string | null;
    tin: string | null;
    kyb_status: KybStatus;
    authorized_pickup_reps?: Array<{
      id: string;
      full_name: string;
      phone: string;
      id_last4: string;
      is_active: boolean;
    }>;
  }>;
}

export const AdminCrmWarrantyPage: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const queryClient = useQueryClient();

  const canReadCrm = hasPermission('crm:dealer:read');
  const canWriteCrm = hasPermission('crm:dealer:write');
  const canReviewKyb = hasPermission('crm:kyb:review');
  const canReviewRma = hasPermission('qa:rma:review');

  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [kybNotesById, setKybNotesById] = useState<Record<string, string>>({});
  const [activeTab, setActiveTab] = useState<string>(
    canReviewKyb ? 'kyb' : canReadCrm ? 'clients' : 'warranty'
  );

  // Client Directory Search & Inline Edit State
  const [clientSearch, setClientSearch] = useState('');
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAccountType, setEditAccountType] = useState<AccountType>('dealer');
  const [editMaxUnits, setEditMaxUnits] = useState('10');
  const [editMaxOrders, setEditMaxOrders] = useState('2');
  const [editOrgId, setEditOrgId] = useState<string | null>(null);
  const [editOrgName, setEditOrgName] = useState('');
  const [editOrgCac, setEditOrgCac] = useState('');
  const [editOrgTin, setEditOrgTin] = useState('');
  const [editOrgKyb, setEditOrgKyb] = useState<KybStatus>('unverified');
  const [editAssignedRepId, setEditAssignedRepId] = useState('');
  const [savingClient, setSavingClient] = useState(false);

  // Client CRM Call / Visit Follow-Up Notes
  const [noteTypeByClient, setNoteTypeByClient] = useState<Record<string, 'call' | 'whatsapp' | 'hub_visit' | 'follow_up' | 'risk_flag'>>({});
  const [noteTextByClient, setNoteTextByClient] = useState<Record<string, string>>({});
  const [savingNoteFor, setSavingNoteFor] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['admin-crm-warranty'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return { waitlist: [], kyb: [], rmas: [], clients: [] as ClientProfileRow[], notes: [], reps: [] };
      const [wlRes, kybRes, rmaRes, clientsRes, notesRes, repsRes] = await Promise.all([
        canReadCrm
          ? supabase
              .from('stock_demand_requests')
              .select('id, requested_model_text, sim_spec, grade, requested_qty, contact_phone_or_email, status, created_at')
              .order('created_at', { ascending: false })
              .limit(25)
          : Promise.resolve({ data: [] }),
        canReviewKyb
          ? supabase
              .from('kyb_submissions')
              .select('id, organization_id, document_type, original_filename, status, created_at, organizations(legal_name)')
              .eq('status', 'pending')
              .order('created_at', { ascending: true })
          : Promise.resolve({ data: [] }),
        canReviewRma
          ? supabase
              .from('warranty_claims')
              .select('id, rma_number, order_id, buyer_user_id, unit_id, issue_description, status, created_at')
              .in('status', ['submitted', 'qa_review', 'awaiting_return_unit', 'unit_inspected'])
              .order('created_at', { ascending: true })
          : Promise.resolve({ data: [] }),
        canReadCrm
          ? supabase
              .from('profiles')
              .select(
                'id, email, full_name, phone, city, state, account_type, max_hold_units, max_open_unpaid_orders, hold_priority_suspended_until, assigned_rep_user_id, created_at, organizations!owner_user_id(id, legal_name, cac_number, tin, kyb_status, authorized_pickup_reps(id, full_name, phone, id_last4, is_active))'
              )
              .order('created_at', { ascending: false })
              .limit(150)
          : Promise.resolve({ data: [] }),
        canReadCrm
          ? supabase
              .from('client_crm_notes')
              .select('id, buyer_user_id, note_type, body, created_at, author:profiles!created_by(full_name, email)')
              .order('created_at', { ascending: false })
              .limit(200)
          : Promise.resolve({ data: [] }),
        canReadCrm
          ? supabase
              .from('staff')
              .select('user_id, staff_code, job_title, profile:profiles!user_id(full_name, email)')
              .eq('is_active', true)
              .order('staff_code')
          : Promise.resolve({ data: [] }),
      ]);
      return {
        waitlist: wlRes.data ?? [],
        kyb: kybRes.data ?? [],
        rmas: rmaRes.data ?? [],
        clients: (clientsRes.data ?? []) as unknown as ClientProfileRow[],
        notes: notesRes.data ?? [],
        reps: repsRes.data ?? [],
      };
    },
  });

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    const list = data?.clients ?? [];
    if (!q) return list;
    return list.filter((c) => {
      const org = c.organizations?.[0];
      return (
        c.email.toLowerCase().includes(q) ||
        (c.full_name ?? '').toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q) ||
        (org?.legal_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [data?.clients, clientSearch]);

  const startEditClient = (c: ClientProfileRow) => {
    if (editingClientId === c.id) {
      setEditingClientId(null);
      return;
    }
    const org = c.organizations?.[0] ?? null;
    setEditingClientId(c.id);
    setEditFullName(c.full_name ?? '');
    setEditPhone(c.phone ?? '');
    setEditAccountType(c.account_type);
    setEditMaxUnits(String(c.max_hold_units));
    setEditMaxOrders(String(c.max_open_unpaid_orders));
    setEditOrgId(org?.id ?? null);
    setEditOrgName(org?.legal_name ?? '');
    setEditOrgCac(org?.cac_number ?? '');
    setEditOrgTin(org?.tin ?? '');
    setEditOrgKyb(org?.kyb_status ?? 'unverified');
    setEditAssignedRepId(c.assigned_rep_user_id ?? '');
  };

  const handleAddClientNote = async (clientId: string) => {
    const supabase = getSupabaseClient();
    const text = (noteTextByClient[clientId] ?? '').trim();
    if (!supabase || !user || !text) return;
    setSavingNoteFor(clientId);
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.from('client_crm_notes').insert({
      buyer_user_id: clientId,
      note_type: noteTypeByClient[clientId] ?? 'follow_up',
      body: text,
      created_by: user.id,
    });
    setSavingNoteFor(null);
    if (error) {
      setErrMsg(error.message);
    } else {
      setNoteTextByClient((prev) => ({ ...prev, [clientId]: '' }));
      setMsg('Client CRM follow-up note logged.');
      await queryClient.invalidateQueries({ queryKey: ['admin-crm-warranty'] });
    }
  };

  const handleSaveClient = async (e: React.FormEvent, clientId: string) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setSavingClient(true);
    setMsg(null);
    setErrMsg(null);

    const parsedUnits = Math.max(0, Math.min(5000, parseInt(editMaxUnits || '10', 10) || 0));
    const parsedOrders = Math.max(0, Math.min(100, parseInt(editMaxOrders || '2', 10) || 0));

    const { error: profErr } = await supabase
      .from('profiles')
      .update({
        full_name: editFullName.trim() || null,
        phone: editPhone.trim() || null,
        account_type: editAccountType,
        max_hold_units: parsedUnits,
        max_open_unpaid_orders: parsedOrders,
        assigned_rep_user_id: editAssignedRepId || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', clientId);

    if (profErr) {
      setSavingClient(false);
      setErrMsg(profErr.message);
      return;
    }

    if (editOrgId && editOrgName.trim()) {
      const orgUpdate: Record<string, string | null> = {
        legal_name: editOrgName.trim(),
        cac_number: editOrgCac.trim() || null,
        tin: editOrgTin.trim() || null,
        updated_at: new Date().toISOString(),
      };
      if (canReviewKyb) {
        orgUpdate.kyb_status = editOrgKyb;
      }
      const { error: orgErr } = await supabase
        .from('organizations')
        .update(orgUpdate)
        .eq('id', editOrgId);

      if (orgErr) {
        setSavingClient(false);
        setErrMsg(`Profile saved, but organization update failed: ${orgErr.message}`);
        return;
      }
    }

    setSavingClient(false);
    setEditingClientId(null);
    setMsg('Client profile, wholesale hold caps, and organization settings updated.');
    await queryClient.invalidateQueries({ queryKey: ['admin-crm-warranty'] });
  };

  const handleToggleCooldown = async (clientId: string, clear: boolean) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setBusyId(clientId);
    setMsg(null);
    setErrMsg(null);
    const nextUntil = clear ? null : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { error } = await supabase
      .from('profiles')
      .update({ hold_priority_suspended_until: nextUntil, updated_at: new Date().toISOString() })
      .eq('id', clientId);
    setBusyId(null);
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg(clear ? 'Client stock-hold cooldown cleared.' : 'Applied 7-day stock-hold cooldown to client.');
      await queryClient.invalidateQueries({ queryKey: ['admin-crm-warranty'] });
    }
  };

  const handleRevokeClientRunner = async (repId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase
      .from('authorized_pickup_reps')
      .update({ is_active: false, revoked_at: new Date().toISOString() })
      .eq('id', repId);
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg('Authorized pickup runner revoked immediately.');
      await queryClient.invalidateQueries({ queryKey: ['admin-crm-warranty'] });
    }
  };

  const handleKybDecision = async (kybId: string, docType: string, approved: boolean) => {
    const supabase = getSupabaseClient();
    if (!supabase || !user) return;
    const note = (kybNotesById[kybId] ?? '').trim();
    if (!approved && !note) {
      setErrMsg('Enter a clear rejection reason before rejecting a KYB document so the dealer knows what to re-upload.');
      return;
    }

    setBusyId(kybId);
    setMsg(null);
    setErrMsg(null);
    const { data: rpcRes, error } = await supabase.rpc('review_kyb_submission', {
      p_kyb_id: kybId,
      p_decision: approved ? 'approved' : 'rejected',
      p_notes: note || null,
    });
    setBusyId(null);

    if (error) {
      setErrMsg(error.message);
      return;
    }

    const result = rpcRes as {
      organization_name?: string;
      recipient_user_id?: string;
    } | null;

    let emailNotice = '';
    if (result?.recipient_user_id) {
      const emailRes = await sendTransactionalAlertEmail({
        recipientUserId: result.recipient_user_id,
        templateKey: 'kyb_reviewed',
        subject: approved
          ? 'MyElectrade: Your Business KYB Is Verified'
          : 'MyElectrade: KYB Document Requires Re-Upload',
        badgeLabel: approved ? 'KYB Verified' : 'KYB Action Required',
        heading: approved
          ? 'Business KYB Approved'
          : 'KYB Submission Needs a Clearer Document',
        message: approved
          ? `Your ${docType} for ${result.organization_name || 'your business'} has been verified. Your wholesale stock-hold limits have been upgraded to 50 units and 5 open orders.`
          : `Your ${docType} for ${result.organization_name || 'your business'} could not be approved.\n\nReason: ${note}\n\nPlease upload an updated document from your Dealer Portal Account page.`,
        ctaLabel: 'Open Account Settings',
        ctaPath: '/app/account',
      });
      emailNotice = emailRes.sent
        ? ' In-app alert and email sent.'
        : ' In-app alert created.';
    }

    setKybNotesById((prev) => {
      const next = { ...prev };
      delete next[kybId];
      return next;
    });
    setMsg(
      approved
        ? `Dealer KYB verified and hold limits upgraded to 50 units / 5 open orders.${emailNotice}`
        : `Dealer KYB document rejected with feedback.${emailNotice}`
    );
    await queryClient.invalidateQueries({ queryKey: ['admin-crm-warranty'] });
  };

  const handlePrintClientStatement = async (c: ClientProfileRow) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const { data: ordRows } = await supabase
      .from('orders')
      .select('order_number, created_at, status, total_kobo, paid_kobo')
      .eq('buyer_user_id', c.id)
      .order('created_at', { ascending: false })
      .limit(100);

    openPrintableClientStatement({
      clientName: c.full_name || c.email,
      clientEmail: c.email,
      organizationName: c.organizations?.[0]?.legal_name || null,
      orders: (ordRows ?? []).map((o) => ({
        orderNumber: String(o.order_number),
        createdAt: String(o.created_at),
        status: String(o.status),
        totalKobo: Number(o.total_kobo || 0),
        paidKobo: Number(o.paid_kobo || 0),
      })),
    });
  };

  const handleOpenKybDoc = async (kybId: string) => {
    try {
      const res = await fetchSignedPrivateDownloadUrl({ table: 'kyb_submissions', recordId: kybId });
      window.open(res.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to open signed KYB document.');
    }
  };

  const handleRmaDecision = async (
    rma: { id: string; rma_number: string; buyer_user_id: string },
    nextStatus: 'approved_swap' | 'approved_credit' | 'rejected_with_reason'
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase || !user) return;
    setMsg(null);
    setErrMsg(null);
    const resolutionNotes =
      nextStatus === 'rejected_with_reason'
        ? 'Failed 5-criteria untampered / Activation Lock check'
        : 'Passed 5-criteria Lagos Hub QA inspection';
    const { error } = await supabase
      .from('warranty_claims')
      .update({
        status: nextStatus,
        seal_intact_verified: nextStatus !== 'rejected_with_reason',
        no_physical_or_liquid_damage_verified: nextStatus !== 'rejected_with_reason',
        activation_lock_off_verified: nextStatus !== 'rejected_with_reason',
        imei_manifest_matched: true,
        inspected_by: user.id,
        inspected_at: new Date().toISOString(),
        resolution_notes: resolutionNotes,
      })
      .eq('id', rma.id);
    if (error) {
      setErrMsg(error.message);
    } else {
      const emailRes = await sendTransactionalAlertEmail({
        recipientUserId: rma.buyer_user_id,
        templateKey: 'warranty_updated',
        subject: `MyElectrade Warranty Update: ${rma.rma_number}`,
        badgeLabel: 'Warranty QA',
        heading: `RMA ${rma.rma_number} Updated`,
        message: `Status: ${nextStatus.replace(/_/g, ' ')}.\n\nQA Notes: ${resolutionNotes}`,
        ctaLabel: 'View Warranty Claims',
        ctaPath: '/app/warranty',
      });
      setMsg(
        `Warranty claim updated to ${nextStatus}. In-app alert created${emailRes.sent ? ' and email sent.' : '.'}`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-crm-warranty'] });
    }
  };

  const handleUpdateWaitlistStatus = async (id: string, status: 'planned_in_po' | 'notified') => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    await supabase
      .from('stock_demand_requests')
      .update({ status, notified_at: status === 'notified' ? new Date().toISOString() : null })
      .eq('id', id);
    await queryClient.invalidateQueries({ queryKey: ['admin-crm-warranty'] });
  };

  const tabs = useMemo(() => {
    const list: Array<{ id: string; label: string; badge?: number }> = [];
    if (canReviewKyb) list.push({ id: 'kyb', label: 'Verification Queue', badge: data?.kyb.length ?? 0 });
    if (canReadCrm) list.push({ id: 'clients', label: 'Client Accounts', badge: data?.clients.length ?? 0 });
    if (canReviewRma) list.push({ id: 'warranty', label: 'Warranty Claims', badge: data?.rmas.length ?? 0 });
    if (canReadCrm) list.push({ id: 'restock', label: 'Restock Requests', badge: data?.waitlist.length ?? 0 });
    return list;
  }, [canReviewKyb, canReadCrm, canReviewRma, data]);

  const effectiveTab = tabs.some((t) => t.id === activeTab) ? activeTab : (tabs[0]?.id ?? 'clients');

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Clients, Verification & Warranty"
        subtitle="Review CAC documents, manage buyer limits and accounts, process warranty inspections, and track restock requests."
      />

      {tabs.length > 0 && (
        <TabBar tabs={tabs} activeId={effectiveTab} onChange={setActiveTab} />
      )}

      {msg && <FeedbackBanner tone="success">{msg}</FeedbackBanner>}
      {errMsg && <FeedbackBanner tone="error">{errMsg}</FeedbackBanner>}

      {/* Pending KYB Queue */}
      {canReviewKyb && effectiveTab === 'kyb' && (
        <SectionCard title={`Pending Business Verification (${data?.kyb.length ?? 0})`}>
          {(data?.kyb ?? []).length === 0 ? (
            <p className="text-sm text-ink-muted">No pending business verification documents.</p>
          ) : (
            <div className="divide-y divide-line">
              {(data?.kyb ?? []).map((k: Record<string, unknown>) => {
                const kybId = String(k.id);
                const docType = String(k.document_type);
                return (
                  <div key={kybId} className="space-y-3 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-ink">
                          {(k.organizations as { legal_name?: string } | null)?.legal_name || 'Business'}
                        </div>
                        <div className="mt-0.5 text-xs text-ink-muted">
                          {formatDocumentType(docType)} · {String(k.original_filename)}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button variant="ghost" size="sm" onClick={() => void handleOpenKybDoc(kybId)}>
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>View Document</span>
                        </Button>
                        <Button
                          size="sm"
                          loading={busyId === kybId}
                          onClick={() => void handleKybDecision(kybId, docType, true)}
                        >
                          Approve
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          loading={busyId === kybId}
                          onClick={() => void handleKybDecision(kybId, docType, false)}
                        >
                          Reject
                        </Button>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={kybNotesById[kybId] ?? ''}
                      onChange={(e) =>
                        setKybNotesById((prev) => ({ ...prev, [kybId]: e.target.value }))
                      }
                      placeholder="Review note or rejection reason (shown to the buyer)"
                      className={INPUT_CLASS}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* Client & Dealer Account Directory */}
      {canReadCrm && effectiveTab === 'clients' && (
        <SectionCard
          title={`Client Accounts (${filteredClients.length})`}
          description="Adjust order hold caps, clear cooldowns, update account types, or revoke pickup runners."
          headerAction={
            <div className="relative w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                placeholder="Search name, email, business..."
                className={`${INPUT_CLASS} pl-9`}
              />
            </div>
          }
        >
          {filteredClients.length === 0 ? (
            <p className="text-sm text-ink-muted">No matching client accounts found.</p>
          ) : (
            <div className="divide-y divide-line">
              {filteredClients.map((c) => {
                const org = c.organizations?.[0] ?? null;
                const activeReps = (org?.authorized_pickup_reps ?? []).filter((r) => r.is_active);
                const cooldownActive =
                  Boolean(c.hold_priority_suspended_until) &&
                  new Date(c.hold_priority_suspended_until!).getTime() > Date.now();
                const isEditing = editingClientId === c.id;

                return (
                  <div key={c.id} className="space-y-3 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-ink">{c.full_name || 'Unnamed User'}</span>
                          <StatusBadge tone="neutral">{formatAccountType(c.account_type)}</StatusBadge>
                          {org && (
                            <StatusBadge tone={org.kyb_status === 'verified' ? 'success' : 'warning'}>
                              {org.legal_name} ({formatKybStatus(org.kyb_status)})
                            </StatusBadge>
                          )}
                          {cooldownActive && (
                            <StatusBadge tone="danger">Cooldown Active</StatusBadge>
                          )}
                        </div>
                        <div className="text-xs text-ink-muted">
                          {c.email}
                          {c.phone ? ` · ${c.phone}` : ''}
                          {' · '}Limits: {c.max_hold_units} units, {c.max_open_unpaid_orders} open orders
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handlePrintClientStatement(c)}
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5" />
                          <span>Statement</span>
                        </Button>
                        <Link to={`/admin/messages?buyer=${c.id}`}>
                          <Button variant="ghost" size="sm">
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>Message</span>
                          </Button>
                        </Link>
                        {canWriteCrm && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => startEditClient(c)}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            <span>{isEditing ? 'Close' : 'Manage'}</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    {isEditing && canWriteCrm && (
                      <form
                        onSubmit={(e) => void handleSaveClient(e, c.id)}
                        className="space-y-4 rounded-xl border border-line-strong bg-surface-soft p-4"
                      >
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                          <div>
                            <label className={LABEL_CLASS}>Full Name</label>
                            <input
                              type="text"
                              value={editFullName}
                              onChange={(e) => setEditFullName(e.target.value)}
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div>
                            <label className={LABEL_CLASS}>Phone</label>
                            <input
                              type="text"
                              value={editPhone}
                              onChange={(e) => setEditPhone(e.target.value)}
                              className={`${INPUT_CLASS} font-mono-tabular`}
                            />
                          </div>
                          <div>
                            <label className={LABEL_CLASS}>Account Type</label>
                            <select
                              value={editAccountType}
                              onChange={(e) => setEditAccountType(e.target.value as AccountType)}
                              className={SELECT_CLASS}
                            >
                              <option value="individual">Individual Buyer</option>
                              <option value="dealer">Wholesale Reseller</option>
                              <option value="corporate">Corporate Buyer</option>
                            </select>
                          </div>
                          <div>
                            <label className={LABEL_CLASS}>Max Units Per Order</label>
                            <input
                              type="number"
                              min={0}
                              max={5000}
                              value={editMaxUnits}
                              onChange={(e) => setEditMaxUnits(e.target.value)}
                              className={`${INPUT_CLASS} font-mono-tabular`}
                            />
                          </div>
                          <div>
                            <label className={LABEL_CLASS}>Max Open Orders</label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={editMaxOrders}
                              onChange={(e) => setEditMaxOrders(e.target.value)}
                              className={`${INPUT_CLASS} font-mono-tabular`}
                            />
                          </div>
                          <div>
                            <label className={LABEL_CLASS}>Assigned Account Rep</label>
                            <select
                              value={editAssignedRepId}
                              onChange={(e) => setEditAssignedRepId(e.target.value)}
                              className={SELECT_CLASS}
                            >
                              <option value="">Unassigned</option>
                              {(data?.reps ?? []).map((r: Record<string, unknown>) => {
                                const prRaw = r.profile as { full_name?: string; email?: string } | Array<{ full_name?: string; email?: string }> | null;
                                const pr = Array.isArray(prRaw) ? prRaw[0] : prRaw;
                                return (
                                  <option key={String(r.user_id)} value={String(r.user_id)}>
                                    {pr?.full_name || pr?.email || String(r.staff_code)} ({String(r.staff_code)})
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                        </div>

                        {editOrgId && (
                          <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2 lg:grid-cols-4">
                            <div>
                              <label className={LABEL_CLASS}>Business Name</label>
                              <input
                                type="text"
                                value={editOrgName}
                                onChange={(e) => setEditOrgName(e.target.value)}
                                className={INPUT_CLASS}
                              />
                            </div>
                            <div>
                              <label className={LABEL_CLASS}>CAC Number</label>
                              <input
                                type="text"
                                value={editOrgCac}
                                onChange={(e) => setEditOrgCac(e.target.value)}
                                className={`${INPUT_CLASS} font-mono-tabular`}
                              />
                            </div>
                            <div>
                              <label className={LABEL_CLASS}>TIN</label>
                              <input
                                type="text"
                                value={editOrgTin}
                                onChange={(e) => setEditOrgTin(e.target.value)}
                                className={`${INPUT_CLASS} font-mono-tabular`}
                              />
                            </div>
                            {canReviewKyb && (
                              <div>
                                <label className={LABEL_CLASS}>Verification Status</label>
                                <select
                                  value={editOrgKyb}
                                  onChange={(e) => setEditOrgKyb(e.target.value as KybStatus)}
                                  className={SELECT_CLASS}
                                >
                                  <option value="unverified">Not Verified</option>
                                  <option value="pending">Under Review</option>
                                  <option value="verified">Verified</option>
                                  <option value="rejected">Action Needed</option>
                                </select>
                              </div>
                            )}
                          </div>
                        )}

                        {activeReps.length > 0 && (
                          <div className="border-t border-line pt-3">
                            <div className={LABEL_CLASS}>Authorized Pickup Runners</div>
                            <div className="flex flex-wrap gap-2">
                              {activeReps.map((rep) => (
                                <div
                                  key={rep.id}
                                  className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs"
                                >
                                  <span>
                                    {rep.full_name} ({rep.phone}, NIN ending {rep.id_last4})
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void handleRevokeClientRunner(rep.id)}
                                    className="inline-flex items-center gap-1 font-medium text-red-600 hover:underline"
                                  >
                                    <UserMinus className="h-3 w-3" />
                                    <span>Revoke</span>
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Client CRM Follow-Up Notes Log */}
                        <div className="space-y-2.5 border-t border-line pt-3">
                          <div className={LABEL_CLASS}>CRM Call, Visit &amp; Follow-Up Notes</div>
                          <div className="flex flex-wrap gap-2">
                            <select
                              value={noteTypeByClient[c.id] ?? 'follow_up'}
                              onChange={(ev) =>
                                setNoteTypeByClient((prev) => ({
                                  ...prev,
                                  [c.id]: ev.target.value as 'call' | 'whatsapp' | 'hub_visit' | 'follow_up' | 'risk_flag',
                                }))
                              }
                              className="rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-xs text-ink"
                            >
                              <option value="follow_up">Follow-Up</option>
                              <option value="call">Phone Call</option>
                              <option value="whatsapp">WhatsApp Chat</option>
                              <option value="hub_visit">Hub Visit</option>
                              <option value="risk_flag">Risk / Alert Note</option>
                            </select>
                            <input
                              type="text"
                              value={noteTextByClient[c.id] ?? ''}
                              onChange={(ev) =>
                                setNoteTextByClient((prev) => ({ ...prev, [c.id]: ev.target.value }))
                              }
                              placeholder="Log call summary, preferred models, or next follow-up..."
                              className="min-w-[200px] flex-1 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs text-ink"
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              loading={savingNoteFor === c.id}
                              onClick={() => void handleAddClientNote(c.id)}
                            >
                              Log Note
                            </Button>
                          </div>
                          {(data?.notes ?? [])
                            .filter((n: { buyer_user_id: string }) => n.buyer_user_id === c.id)
                            .slice(0, 4)
                            .map((n: Record<string, unknown>) => {
                              const authRaw = n.author as { full_name?: string; email?: string } | Array<{ full_name?: string; email?: string }> | null;
                              const auth = Array.isArray(authRaw) ? authRaw[0] : authRaw;
                              return (
                                <div key={String(n.id)} className="rounded-lg border border-line bg-surface px-3 py-2 text-xs">
                                  <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                                    <span className="font-semibold uppercase text-accent">
                                      {String(n.note_type).replace(/_/g, ' ')} · {auth?.full_name || auth?.email || 'Staff'}
                                    </span>
                                    <span>{new Date(String(n.created_at)).toLocaleString('en-NG')}</span>
                                  </div>
                                  <div className="mt-1 text-ink">{String(n.body)}</div>
                                </div>
                              );
                            })}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                          <div>
                            {cooldownActive ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                loading={busyId === c.id}
                                onClick={() => void handleToggleCooldown(c.id, true)}
                              >
                                Clear Cooldown
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                loading={busyId === c.id}
                                onClick={() => void handleToggleCooldown(c.id, false)}
                              >
                                Apply 7-Day Cooldown
                              </Button>
                            )}
                          </div>
                          <Button type="submit" size="sm" loading={savingClient}>
                            Save Changes
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* Warranty RMA Inspection Bench */}
      {canReviewRma && effectiveTab === 'warranty' && (
        <SectionCard title={`Warranty Inspection Queue (${data?.rmas.length ?? 0})`}>
          {(data?.rmas ?? []).length === 0 ? (
            <p className="text-sm text-ink-muted">No active warranty claims awaiting inspection.</p>
          ) : (
            <div className="divide-y divide-line">
              {(data?.rmas ?? []).map((r: Record<string, string>) => {
                const rmaPayload = {
                  id: r.id,
                  rma_number: r.rma_number,
                  buyer_user_id: r.buyer_user_id,
                };
                return (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                    <div>
                      <div className="font-mono-tabular text-sm font-semibold text-ink">{r.rma_number}</div>
                      <div className="mt-0.5 text-xs text-ink-muted">{r.issue_description}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone="warning">{formatRmaStatus(r.status)}</StatusBadge>
                      <Button size="sm" onClick={() => void handleRmaDecision(rmaPayload, 'approved_swap')}>
                        Approve Replacement
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => void handleRmaDecision(rmaPayload, 'approved_credit')}>
                        Approve Credit
                      </Button>
                      <Button variant="danger" size="sm" onClick={() => void handleRmaDecision(rmaPayload, 'rejected_with_reason')}>
                        Decline
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* Restock Demand Requests */}
      {canReadCrm && effectiveTab === 'restock' && (
        <SectionCard title={`Buyer Restock Requests (${data?.waitlist.length ?? 0})`}>
          {(data?.waitlist ?? []).length === 0 ? (
            <p className="text-sm text-ink-muted">No open restock requests yet.</p>
          ) : (
            <div className="divide-y divide-line">
              {(data?.waitlist ?? []).map((w: Record<string, string | number>) => (
                <div key={String(w.id)} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div>
                    <div className="text-sm font-semibold text-ink">{String(w.requested_model_text)}</div>
                    <div className="mt-0.5 text-xs text-ink-muted">
                      {String(w.sim_spec || 'Any SIM')} · {String(w.grade || 'Any Grade')} · {String(w.contact_phone_or_email)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono-tabular text-sm font-semibold">{String(w.requested_qty)} units</span>
                    <StatusBadge tone="info">{formatWaitlistStatus(String(w.status))}</StatusBadge>
                    {w.status === 'open' && canWriteCrm && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleUpdateWaitlistStatus(String(w.id), 'planned_in_po')}
                      >
                        Plan Restock
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
};
