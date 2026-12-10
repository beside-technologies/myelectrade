import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BarChart3, CheckCircle2, ClipboardCheck, ShieldCheck } from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { computeProfitAndLoss } from '../../lib/accounting.ts';
import { canViewCostAndSupplierData, ROLE_TEMPLATES } from '../../lib/rbac.ts';
import { formatGovernanceMode, formatVatMode } from '../../lib/formatLabels.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { StatusBadge } from '../../components/ui/StatusBadge.tsx';
import { PageHeader, SectionCard } from '../../components/ui/FormControls.tsx';

export const AdminDashboardPage: React.FC = () => {
  const { staffMember, staffRoles, hasPermission } = useAuth();

  const canReadFinancePnl = hasPermission('finance:cogs_pnl:read');
  const primaryRoleCode = staffRoles[0] ?? null;

  const { data: stats } = useQuery({
    queryKey: ['admin-erp-dashboard', canReadFinancePnl, primaryRoleCode],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return null;
      const thirtyDaysAgoIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const thirtyDaysAgoDate = thirtyDaysAgoIso.slice(0, 10);

      const [
        pendingPay,
        paidOrders,
        activeUnits,
        openWaitlist,
        openRma,
        pendingKyb,
        openThreads,
        gov,
        inv30,
        cn30,
        sold30,
        opex30,
        sopRes,
      ] = await Promise.all([
        supabase
          .from('payment_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending_review'),
        supabase
          .from('orders')
          .select('id', { count: 'exact', head: true })
          .in('status', ['paid', 'partially_fulfilled']),
        supabase
          .from('serialized_units')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'available'),
        supabase
          .from('stock_demand_requests')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'open'),
        supabase
          .from('warranty_claims')
          .select('id', { count: 'exact', head: true })
          .in('status', ['submitted', 'qa_review']),
        supabase
          .from('kyb_submissions')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending'),
        supabase
          .from('support_threads')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'open'),
        supabase
          .from('governance_settings')
          .select('governance_mode, vat_mode, company_legal_name')
          .eq('id', 1)
          .maybeSingle(),
        canReadFinancePnl
          ? supabase
              .from('invoices')
              .select('subtotal_kobo, vat_kobo, total_kobo, date_of_supply')
              .gte('date_of_supply', thirtyDaysAgoDate)
          : Promise.resolve({ data: [] }),
        canReadFinancePnl
          ? supabase
              .from('fiscal_credit_notes')
              .select('subtotal_reversal_kobo, vat_reversal_kobo, total_reversal_kobo, issued_at')
              .gte('issued_at', thirtyDaysAgoIso)
          : Promise.resolve({ data: [] }),
        canReadFinancePnl
          ? supabase
              .from('v_unit_profitability')
              .select('landed_cost_kobo, estimated_landed_cost_kobo, repair_cost_kobo, warranty_replacement_cost_kobo, cogs_variance_kobo, dispatched_at')
              .in('status', ['dispatched', 'warranty_swapped', 'warranty_credited'])
              .gte('dispatched_at', thirtyDaysAgoIso)
          : Promise.resolve({ data: [] }),
        canReadFinancePnl
          ? supabase
              .from('operating_expenses')
              .select('id, expense_date, category, net_amount_kobo, input_vat_kobo, total_amount_kobo, is_vat_claimable, status')
              .eq('status', 'posted')
              .gte('expense_date', thirtyDaysAgoDate)
          : Promise.resolve({ data: [] }),
        primaryRoleCode
          ? supabase
              .from('role_sops')
              .select('role_code, daily_checklist, workflow_steps, sla_targets, reporting_cadence')
              .eq('role_code', primaryRoleCode)
              .maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const pnl30 = canReadFinancePnl
        ? computeProfitAndLoss({
            invoices: inv30.data ?? [],
            creditNotes: cn30.data ?? [],
            soldUnits: sold30.data ?? [],
            expenses: (opex30.data ?? []) as never[],
          })
        : null;

      return {
        pendingPayments: pendingPay.count ?? 0,
        ordersToPick: paidOrders.count ?? 0,
        availableSerialized: activeUnits.count ?? 0,
        openWaitlist: openWaitlist.count ?? 0,
        openRmas: openRma.count ?? 0,
        pendingKyb: pendingKyb.count ?? 0,
        openThreads: openThreads.count ?? 0,
        governanceMode: gov.data?.governance_mode ?? 'solo_owner_mode',
        vatMode: gov.data?.vat_mode ?? 'standard_7_5',
        companyLegalName: gov.data?.company_legal_name ?? 'MyElectrade',
        pnl30,
        roleSop: sopRes.data as {
          role_code: string;
          daily_checklist: string[];
          workflow_steps: string[];
          sla_targets: string[];
          reporting_cadence: string;
        } | null,
      };
    },
  });

  const costVisible = canViewCostAndSupplierData(staffRoles);
  const roleLabels = staffRoles.map((r) => ROLE_TEMPLATES[r]?.label || r).join(', ');

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Operations Overview"
        subtitle={`${staffMember?.job_title || 'Staff'} (${staffMember?.staff_code || 'STAFF'}) · ${roleLabels}`}
        actions={
          <>
            <StatusBadge tone="info">
              {formatGovernanceMode(stats?.governanceMode || 'solo_owner_mode')}
            </StatusBadge>
            <StatusBadge tone={costVisible ? 'success' : 'neutral'}>
              {costVisible ? 'Full Cost Access' : 'Cost Data Masked'}
            </StatusBadge>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          to="/admin/wms"
          className="rounded-xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong"
        >
          <div className="text-xs font-medium text-ink-muted">Available Devices</div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-ink">
            {stats?.availableSerialized ?? 0}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-ink-muted">
            <span>{stats?.ordersToPick ?? 0} paid orders to pack</span>
            <ArrowRight className="h-3.5 w-3.5 text-accent" />
          </div>
        </Link>

        <Link
          to="/admin/payments"
          className="rounded-xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong"
        >
          <div className="text-xs font-medium text-ink-muted">Pending Bank Transfers</div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-accent">
            {stats?.pendingPayments ?? 0}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-ink-muted">
            <span>Review receipts &amp; invoices</span>
            <ArrowRight className="h-3.5 w-3.5 text-accent" />
          </div>
        </Link>

        <Link
          to="/admin/crm"
          className="rounded-xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong"
        >
          <div className="text-xs font-medium text-ink-muted">Pending KYB Reviews</div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-ink">
            {stats?.pendingKyb ?? 0}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-ink-muted">
            <span>
              {stats?.openRmas ?? 0} warranty · {stats?.openWaitlist ?? 0} restock requests
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-accent" />
          </div>
        </Link>

        <Link
          to="/admin/messages"
          className="rounded-xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong"
        >
          <div className="text-xs font-medium text-ink-muted">Open Support Chats</div>
          <div className="mt-2 font-mono-tabular text-2xl font-bold text-ink">
            {stats?.openThreads ?? 0}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-ink-muted">
            <span>Reply or message buyers</span>
            <ArrowRight className="h-3.5 w-3.5 text-accent" />
          </div>
        </Link>
      </div>

      {/* Role-Aware Quick Actions (Tailored Strictly to Signed-In Staff Permissions) */}
      <SectionCard
        title="Quick Actions"
        description="Direct shortcuts matching your assigned role permissions."
      >
        <div className="flex flex-wrap gap-2.5">
          {hasPermission('crm:marketing:manage') && (
            <Link
              to="/admin/marketing"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface-soft px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
            >
              <span>Launch Stock Broadcast</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {hasPermission('catalog:product:write') && (
            <Link
              to="/admin/catalog"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface-soft px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
            >
              <span>Add Product &amp; Pricing</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {hasPermission('finance:payment:confirm') && (
            <Link
              to="/admin/payments"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface-soft px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
            >
              <span>Verify Bank Transfers</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {(hasPermission('wms:order:pick_pack') || hasPermission('wms:dispatch:handover')) && (
            <Link
              to="/admin/wms"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface-soft px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
            >
              <span>Pick Orders &amp; Verify PIN</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {hasPermission('wms:grn:write') && (
            <Link
              to="/admin/procurement"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface-soft px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
            >
              <span>Scan Incoming Devices</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          <Link
            to="/admin/analytics"
            className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface-soft px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
          >
            <span>{canReadFinancePnl ? 'Open P&L, VAT & WHT' : 'Submit Hub Expense Request'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          {hasPermission('security:rbac:manage') && (
            <Link
              to="/admin/security"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface-soft px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent hover:text-accent"
            >
              <span>Manage Staff &amp; Hubs</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </SectionCard>

      {canReadFinancePnl && stats?.pnl30 && (
        <SectionCard
          title="30-Day Financial Snapshot"
          description="Live Specific-ID Profit & Loss visible only to Owner, Finance Controller, and Auditor roles."
          headerAction={
            <Link
              to="/admin/analytics"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            >
              <BarChart3 className="h-4 w-4" />
              <span>Open Accounting &amp; Analytics</span>
            </Link>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-line bg-surface-soft p-4">
              <div className="text-xs text-ink-muted">30-Day Net Revenue</div>
              <div className="mt-1 font-mono-tabular text-lg font-bold text-ink">
                {formatNairaFromKobo(stats.pnl30.netRevenueKobo)}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-surface-soft p-4">
              <div className="text-xs text-ink-muted">Gross Profit ({stats.pnl30.grossMarginPct.toFixed(1)}%)</div>
              <div className="mt-1 font-mono-tabular text-lg font-bold text-ink">
                {formatNairaFromKobo(stats.pnl30.grossProfitKobo)}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-surface-soft p-4">
              <div className="text-xs text-ink-muted">Operating Expenses</div>
              <div className="mt-1 font-mono-tabular text-lg font-bold text-ink">
                {formatNairaFromKobo(stats.pnl30.operatingExpensesKobo)}
              </div>
            </div>
            <div className="rounded-lg border border-line bg-surface-soft p-4">
              <div className="text-xs text-ink-muted">Net Profit ({stats.pnl30.netMarginPct.toFixed(1)}%)</div>
              <div
                className={`mt-1 font-mono-tabular text-lg font-bold ${
                  stats.pnl30.netOperatingProfitKobo < 0 ? 'text-red-600' : 'text-accent'
                }`}
              >
                {formatNairaFromKobo(stats.pnl30.netOperatingProfitKobo)}
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      {stats?.roleSop && (
        <SectionCard
          title={`My Role & Daily SOP (${ROLE_TEMPLATES[staffRoles[0]]?.label || 'Staff'})`}
          description={`Reporting rhythm: ${stats.roleSop.reporting_cadence}`}
        >
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-line bg-surface-soft p-4 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <ClipboardCheck className="h-4 w-4 text-accent" />
                <span>Daily Shift Checklist</span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-ink-muted">
                {(stats.roleSop.daily_checklist ?? []).map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-line bg-surface-soft p-4 text-xs">
              <div className="font-semibold text-ink">SLA Targets &amp; Standard Workflow</div>
              <ul className="mt-2.5 space-y-1.5 text-ink-muted">
                {(stats.roleSop.sla_targets ?? []).map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </SectionCard>
      )}

      <SectionCard
        title="Business Profile & Security Status"
        headerAction={
          hasPermission('security:rbac:manage') ? (
            <Link to="/admin/security" className="text-sm font-medium text-accent hover:underline">
              Manage settings
            </Link>
          ) : undefined
        }
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-surface-soft p-4">
            <div className="text-xs text-ink-muted">Registered Entity</div>
            <div className="mt-1 text-sm font-semibold text-ink">
              {stats?.companyLegalName || 'MyElectrade'}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface-soft p-4">
            <div className="text-xs text-ink-muted">VAT Policy</div>
            <div className="mt-1 text-sm font-semibold text-ink">
              {formatVatMode(stats?.vatMode || 'standard_7_5')}
            </div>
          </div>
          <div className="rounded-lg border border-line bg-surface-soft p-4">
            <div className="flex items-center gap-1.5 text-xs text-ink-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-accent" />
              <span>Approval Policy</span>
            </div>
            <div className="mt-1 text-sm font-semibold text-ink">
              {formatGovernanceMode(stats?.governanceMode || 'solo_owner_mode')}
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  );
};
