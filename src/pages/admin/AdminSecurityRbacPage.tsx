import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  KeyRound,
  Lock,
  MapPin,
  Plus,
  Power,
  Save,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { getSupabaseClient } from '../../lib/supabase.ts';
import type { GovernanceMode, StaffRoleCode, VatMode } from '../../lib/database.types.ts';
import {
  canViewCostAndSupplierData,
  detectIncompatibleRoleAssignment,
  ORDERED_ROLE_CODES,
  ROLE_TEMPLATES,
} from '../../lib/rbac.ts';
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
  TEXTAREA_CLASS,
} from '../../components/ui/FormControls.tsx';

interface RoleRow {
  code: StaffRoleCode;
  name: string;
  description: string;
}

interface PermissionRow {
  code: string;
  module: string;
  resource: string;
  action: string;
  description: string;
}

interface RolePermRow {
  role_code: StaffRoleCode;
  permission_code: string;
}

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  address: string;
  city: string;
  state: string;
  is_central_hub: boolean;
  is_active: boolean;
  warehouse_bins?: Array<{ id: string }>;
}

interface StaffDirectoryRow {
  id: string;
  user_id: string;
  staff_code: string;
  job_title: string;
  is_active: boolean;
  created_at: string;
  profile: {
    id: string;
    full_name: string | null;
    email: string;
    phone: string | null;
  } | null;
  staff_roles: Array<{ role_code: StaffRoleCode }>;
  staff_warehouse_scopes: Array<{ warehouses: { id: string; code: string; name: string } | null }>;
}

const MODULE_LABELS: Record<string, string> = {
  security: 'Security, Roles & Audit',
  catalog: 'Catalog, Pricing & FX',
  procurement: 'Procurement & Suppliers',
  wms: 'Warehouse & Dispatch',
  qa: 'QA & Warranty Repair',
  orders: 'Wholesale Orders',
  crm: 'Clients, Verification & Chat',
  finance: 'Finance, Transfers & Tax',
};

function groupPermissionsByModule(perms: PermissionRow[]): Array<[string, PermissionRow[]]> {
  const map = new Map<string, PermissionRow[]>();
  for (const p of perms) {
    const list = map.get(p.module) ?? [];
    list.push(p);
    map.set(p.module, list);
  }
  return Array.from(map.entries());
}

export const AdminSecurityRbacPage: React.FC = () => {
  const { hasPermission, staffRoles } = useAuth();
  const queryClient = useQueryClient();

  const isOwner = staffRoles.includes('owner');
  const canManageRbac = hasPermission('security:rbac:manage');
  const canReadRbac = hasPermission('security:rbac:read') || canManageRbac;

  // Add / Promote Staff Form
  const [newEmail, setNewEmail] = useState('');
  const [newJobTitle, setNewJobTitle] = useState('');
  const [newStaffCode, setNewStaffCode] = useState('');
  const [newRole, setNewRole] = useState<StaffRoleCode>('ops_catalog_manager');
  const [newWarehouseCode, setNewWarehouseCode] = useState('LAG-HUB-01');
  const [promoting, setPromoting] = useState(false);

  // Per-staff role & warehouse assignment dropdowns
  const [addRoleByStaffId, setAddRoleByStaffId] = useState<Record<string, StaffRoleCode>>({});
  const [addWhByStaffId, setAddWhByStaffId] = useState<Record<string, string>>({});
  const [previewRoleCode, setPreviewRoleCode] = useState<StaffRoleCode>('ops_catalog_manager');
  const [busyStaffId, setBusyStaffId] = useState<string | null>(null);

  // New Warehouse Location Form
  const [whCode, setWhCode] = useState('');
  const [whName, setWhName] = useState('');
  const [whCity, setWhCity] = useState('');
  const [whState, setWhState] = useState('');
  const [whAddress, setWhAddress] = useState('');
  const [whCentral, setWhCentral] = useState(false);
  const [savingWh, setSavingWh] = useState(false);
  const [busyWhId, setBusyWhId] = useState<string | null>(null);

  // Governance & Tax Form
  const [govMode, setGovMode] = useState<GovernanceMode>('solo_owner_mode');
  const [vatMode, setVatMode] = useState<VatMode>('standard_7_5');
  const [legalName, setLegalName] = useState('');
  const [cacNumber, setCacNumber] = useState('');
  const [tinNumber, setTinNumber] = useState('');
  const [hubAddress, setHubAddress] = useState('');

  // TOTP MFA state
  const [totpQr, setTotpQr] = useState<string | null>(null);
  const [totpFactorId, setTotpFactorId] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // Role SOP Inline Editor (Owner only)
  const [sopDraftByRole, setSopDraftByRole] = useState<
    Record<string, { checklist: string; slas: string; cadence: string }>
  >({});
  const [savingSop, setSavingSop] = useState(false);

  const [secTab, setSecTab] = useState<'team' | 'add' | 'roles' | 'warehouses' | 'company' | 'audit'>(
    canReadRbac ? 'team' : 'roles'
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['admin-security-rbac'],
    queryFn: async () => {
      const supabase = getSupabaseClient();
      if (!supabase) {
        return {
          logs: [],
          gov: null,
          roles: [] as RoleRow[],
          permissions: [] as PermissionRow[],
          rolePerms: [] as RolePermRow[],
          staffList: [] as StaffDirectoryRow[],
          warehouses: [] as WarehouseRow[],
          roleSops: [] as Array<{
            role_code: StaffRoleCode;
            daily_checklist: string[];
            workflow_steps: string[];
            sla_targets: string[];
            reporting_cadence: string;
          }>,
        };
      }

      const [logRes, govRes, rolesRes, permsRes, rpRes, staffRes, whRes, sopRes] = await Promise.all([
        supabase
          .from('audit_log')
          .select('id, action, entity_table, entity_id, batch_count, solo_owner_override, reason, created_at')
          .order('created_at', { ascending: false })
          .limit(40),
        supabase
          .from('governance_settings')
          .select('governance_mode, vat_mode, company_legal_name, company_cac_number, company_tin, hub_address')
          .eq('id', 1)
          .maybeSingle(),
        supabase.from('roles').select('code, name, description').order('code'),
        supabase.from('permissions').select('code, module, resource, action, description').order('module, code'),
        supabase.from('role_permissions').select('role_code, permission_code'),
        canReadRbac
          ? supabase
              .from('staff')
              .select(
                'id, user_id, staff_code, job_title, is_active, created_at, profile:profiles!user_id(id, full_name, email, phone), staff_roles(role_code), staff_warehouse_scopes(warehouses(id, code, name))'
              )
              .order('created_at', { ascending: true })
          : Promise.resolve({ data: [] }),
        supabase
          .from('warehouses')
          .select('id, code, name, address, city, state, is_central_hub, is_active, warehouse_bins(id)')
          .order('is_central_hub', { ascending: false })
          .order('code', { ascending: true }),
        supabase
          .from('role_sops')
          .select('role_code, daily_checklist, workflow_steps, sla_targets, reporting_cadence'),
      ]);

      if (govRes.data) {
        setGovMode(govRes.data.governance_mode as GovernanceMode);
        setVatMode(govRes.data.vat_mode as VatMode);
        setLegalName(govRes.data.company_legal_name || '');
        setCacNumber(govRes.data.company_cac_number || '');
        setTinNumber(govRes.data.company_tin || '');
        setHubAddress(govRes.data.hub_address || '');
      }

      return {
        logs: logRes.data ?? [],
        gov: govRes.data,
        roles: (rolesRes.data ?? []) as RoleRow[],
        permissions: (permsRes.data ?? []) as PermissionRow[],
        rolePerms: (rpRes.data ?? []) as RolePermRow[],
        staffList: (staffRes.data ?? []) as unknown as StaffDirectoryRow[],
        warehouses: (whRes.data ?? []) as unknown as WarehouseRow[],
        roleSops: (sopRes.data ?? []) as unknown as Array<{
          role_code: StaffRoleCode;
          daily_checklist: string[];
          workflow_steps: string[];
          sla_targets: string[];
          reporting_cadence: string;
        }>,
      };
    },
  });

  const permissionsByRole = useMemo(() => {
    const permLookup = new Map<string, PermissionRow>();
    for (const p of data?.permissions ?? []) {
      permLookup.set(p.code, p);
    }

    const result = new Map<StaffRoleCode, PermissionRow[]>();
    for (const rp of data?.rolePerms ?? []) {
      const p = permLookup.get(rp.permission_code);
      if (!p) continue;
      const list = result.get(rp.role_code) ?? [];
      list.push(p);
      result.set(rp.role_code, list);
    }
    return result;
  }, [data?.permissions, data?.rolePerms]);

  const roleList = useMemo<RoleRow[]>(() => {
    const dbMap = new Map((data?.roles ?? []).map((r) => [r.code, r]));
    return ORDERED_ROLE_CODES.map((code) => {
      const dbRow = dbMap.get(code);
      const tmpl = ROLE_TEMPLATES[code];
      return {
        code,
        name: dbRow?.name || tmpl.label,
        description: tmpl.description,
      };
    });
  }, [data?.roles]);

  const activeWarehouses = useMemo(
    () => (data?.warehouses ?? []).filter((w) => w.is_active),
    [data?.warehouses]
  );

  const selectedAddRolePerms = useMemo(
    () => groupPermissionsByModule(permissionsByRole.get(newRole) ?? []),
    [permissionsByRole, newRole]
  );

  const explorerRolePerms = useMemo(
    () => groupPermissionsByModule(permissionsByRole.get(previewRoleCode) ?? []),
    [permissionsByRole, previewRoleCode]
  );

  const handlePromoteStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !newEmail.trim()) return;
    setPromoting(true);
    setMsg(null);
    setErrMsg(null);

    const { data: res, error } = await supabase.rpc('upsert_staff_member', {
      p_email: newEmail.trim(),
      p_job_title: newJobTitle.trim() || ROLE_TEMPLATES[newRole].label,
      p_role_code: newRole,
      p_staff_code: newStaffCode.trim() || null,
      p_warehouse_code: newWarehouseCode || null,
    });
    setPromoting(false);

    if (error) {
      setErrMsg(error.message);
    } else {
      const payload = res as { staff_code?: string; role_code?: string } | null;
      setNewEmail('');
      setNewJobTitle('');
      setNewStaffCode('');
      setMsg(
        `Staff member activated (${payload?.staff_code ?? 'STF'}) with role ${ROLE_TEMPLATES[newRole].label}. Audit event logged.`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-security-rbac'] });
    }
  };

  const handleStaffAction = async (
    staffId: string,
    action: 'add_role' | 'remove_role' | 'deactivate' | 'reactivate',
    roleCode?: StaffRoleCode
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setBusyStaffId(staffId);
    setMsg(null);
    setErrMsg(null);

    const { error } = await supabase.rpc('manage_staff_access', {
      p_staff_id: staffId,
      p_action: action,
      p_role_code: roleCode ?? null,
      p_job_title: null,
      p_reason: `Admin RBAC desk action: ${action}${roleCode ? ` (${roleCode})` : ''}`,
    });
    setBusyStaffId(null);

    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg(`Staff access updated (${action.replace('_', ' ')}). Audit log recorded.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-security-rbac'] });
    }
  };

  const handleStaffWarehouseScope = async (
    staffId: string,
    warehouseId: string,
    action: 'add' | 'remove'
  ) => {
    const supabase = getSupabaseClient();
    if (!supabase || !warehouseId) return;
    setBusyStaffId(staffId);
    setMsg(null);
    setErrMsg(null);

    const { error } = await supabase.rpc('manage_staff_warehouses', {
      p_staff_id: staffId,
      p_warehouse_id: warehouseId,
      p_action: action,
    });
    setBusyStaffId(null);

    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg(
        action === 'add'
          ? 'Warehouse access assigned to staff member.'
          : 'Warehouse access removed from staff member.'
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-security-rbac'] });
    }
  };

  const handleCreateWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setSavingWh(true);
    setMsg(null);
    setErrMsg(null);

    const { data: res, error } = await supabase.rpc('create_warehouse_location', {
      p_code: whCode.trim().toUpperCase(),
      p_name: whName.trim(),
      p_city: whCity.trim(),
      p_state: whState.trim(),
      p_address: whAddress.trim(),
      p_is_central_hub: whCentral,
    });
    setSavingWh(false);

    if (error) {
      setErrMsg(error.message);
    } else {
      const payload = res as { code?: string; name?: string } | null;
      setWhCode('');
      setWhName('');
      setWhCity('');
      setWhState('');
      setWhAddress('');
      setWhCentral(false);
      setMsg(
        `Warehouse ${payload?.name || ''} (${payload?.code || ''}) created with 5 ready-to-use operational bins.`
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-security-rbac'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-wms-desk'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-procurement-refs'] });
    }
  };

  const handleToggleWarehouse = async (wh: WarehouseRow) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    if (wh.is_central_hub && wh.is_active) {
      setErrMsg('Set another warehouse as Primary Hub before pausing the current Primary Hub.');
      return;
    }
    setBusyWhId(wh.id);
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase
      .from('warehouses')
      .update({ is_active: !wh.is_active, updated_at: new Date().toISOString() })
      .eq('id', wh.id);
    setBusyWhId(null);
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg(wh.is_active ? `Warehouse ${wh.name} paused.` : `Warehouse ${wh.name} reactivated.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-security-rbac'] });
    }
  };

  const handleSaveRoleSop = async (roleCode: StaffRoleCode) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    const existing = (data?.roleSops ?? []).find((s) => s.role_code === roleCode);
    const draft = sopDraftByRole[roleCode] ?? {
      checklist: (existing?.daily_checklist ?? []).join('\n'),
      slas: (existing?.sla_targets ?? []).join('\n'),
      cadence: existing?.reporting_cadence ?? 'Daily handover summary',
    };
    setSavingSop(true);
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase.from('role_sops').upsert(
      {
        role_code: roleCode,
        daily_checklist: draft.checklist
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        sla_targets: draft.slas
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        reporting_cadence: draft.cadence.trim() || 'Daily handover summary',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'role_code' }
    );
    setSavingSop(false);
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg(`Saved Standard Operating Procedure (SOP) for ${ROLE_TEMPLATES[roleCode].label}.`);
      await queryClient.invalidateQueries({ queryKey: ['admin-security-rbac'] });
    }
  };

  const handleSaveGovernance = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    setErrMsg(null);
    const { error } = await supabase
      .from('governance_settings')
      .update({
        governance_mode: govMode,
        vat_mode: vatMode,
        company_legal_name: legalName.trim(),
        company_cac_number: cacNumber.trim() || null,
        company_tin: tinNumber.trim() || null,
        hub_address: hubAddress.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', 1);
    if (error) {
      setErrMsg(error.message);
    } else {
      setMsg('Company profile and tax settings updated.');
      await queryClient.invalidateQueries({ queryKey: ['admin-security-rbac'] });
    }
  };

  const handleEnrollTotp = async () => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setMsg(null);
    setErrMsg(null);
    const { data: enrolled, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'MyElectrade Admin Authenticator',
    });
    if (error || !enrolled) {
      setErrMsg(error?.message || 'Unable to start TOTP MFA enrollment.');
      return;
    }
    setTotpFactorId(enrolled.id);
    setTotpQr(enrolled.totp.qr_code);
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseClient();
    if (!supabase || !totpFactorId) return;
    const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId: totpFactorId });
    if (chErr || !challenge) {
      setErrMsg(chErr?.message || 'Unable to create MFA challenge.');
      return;
    }
    const { error: verErr } = await supabase.auth.mfa.verify({
      factorId: totpFactorId,
      challengeId: challenge.id,
      code: totpCode.trim(),
    });
    if (verErr) {
      setErrMsg(verErr.message);
    } else {
      setTotpQr(null);
      setTotpCode('');
      setMsg('Authenticator App 2FA is now active on your admin account.');
    }
  };

  const handleExportAuditCsv = () => {
    const header = 'ID,Action,Table,EntityID,BatchCount,SoloOwnerOverride,Reason,Timestamp\n';
    const rows = (data?.logs ?? [])
      .map(
        (l: Record<string, string | number | boolean>) =>
          `${l.id},${l.action},${l.entity_table},${l.entity_id},${l.batch_count},${l.solo_owner_override},"${String(l.reason || '').replace(/"/g, '""')}",${l.created_at}`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `myelectrade_audit_archive_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const addRoleSpec = ROLE_TEMPLATES[newRole];
  const addRoleCanSeeCosts = canViewCostAndSupplierData([newRole]);
  const previewRoleSpec = ROLE_TEMPLATES[previewRoleCode];
  const previewCanSeeCosts = canViewCostAndSupplierData([previewRoleCode]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Staff, Warehouses & Settings"
        subtitle="Manage team access across multiple warehouse locations, compare all 11 roles, configure company tax settings, and review audit logs."
        actions={
          <Button variant="secondary" size="sm" onClick={handleExportAuditCsv}>
            <Download className="h-4 w-4" />
            <span>Export Audit CSV</span>
          </Button>
        }
      />

      {msg && <FeedbackBanner tone="success">{msg}</FeedbackBanner>}
      {errMsg && <FeedbackBanner tone="error">{errMsg}</FeedbackBanner>}

      <TabBar
        activeId={secTab}
        onChange={(id) => setSecTab(id as typeof secTab)}
        tabs={[
          ...(canReadRbac ? [{ id: 'team', label: 'Team Directory', badge: data?.staffList.length ?? 0 }] : []),
          ...(canManageRbac ? [{ id: 'add', label: 'Add Staff' }] : []),
          { id: 'roles', label: 'All Roles Explained', badge: roleList.length },
          { id: 'warehouses', label: 'Warehouses', badge: activeWarehouses.length },
          ...(canManageRbac ? [{ id: 'company', label: 'Company & MFA' }] : []),
          { id: 'audit', label: 'Activity Log' },
        ]}
      />

      {/* 1. ADD / PROMOTE STAFF WITH COMPLETE ROLE PREVIEW */}
      {secTab === 'add' && canManageRbac && (
        <SectionCard
          title="Add Staff Member & Assign Role"
          description="Ask the team member to sign in once first, then enter their email below. Selecting a role previews what they can access and what stays locked before you confirm."
        >
          <form onSubmit={handlePromoteStaff} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <div className="lg:col-span-2">
                <label className={LABEL_CLASS}>Staff Email Address</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="staff@myelectrade.com"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Job Title</label>
                <input
                  type="text"
                  value={newJobTitle}
                  onChange={(e) => setNewJobTitle(e.target.value)}
                  placeholder="e.g., Abuja Hub Supervisor"
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Role to Assign</label>
                <select
                  value={newRole}
                  onChange={(e) => {
                    const code = e.target.value as StaffRoleCode;
                    setNewRole(code);
                    setPreviewRoleCode(code);
                  }}
                  className={SELECT_CLASS}
                >
                  {roleList.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL_CLASS}>Primary Warehouse</label>
                <select
                  value={newWarehouseCode}
                  onChange={(e) => setNewWarehouseCode(e.target.value)}
                  className={SELECT_CLASS}
                >
                  {activeWarehouses.length === 0 ? (
                    <option value="LAG-HUB-01">Primary Fulfillment Hub</option>
                  ) : (
                    activeWarehouses.map((w) => (
                      <option key={w.id} value={w.code}>
                        {w.name} ({w.city})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {/* LIVE BEFORE-YOU-ASSIGN CAPABILITY PREVIEW BOX */}
            <div className="rounded-xl border border-line-strong bg-surface-soft p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                <div className="max-w-2xl">
                  <div className="flex items-center gap-2 text-sm font-semibold text-accent">
                    <Eye className="h-4 w-4" />
                    <span>Role Access Preview: {addRoleSpec.label}</span>
                  </div>
                  <p className="mt-1 text-sm text-ink">{addRoleSpec.description}</p>
                  <p className="mt-1 text-xs text-ink-muted">
                    <strong className="text-ink">Best for:</strong> {addRoleSpec.bestFor}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={addRoleCanSeeCosts ? 'warning' : 'success'}>
                    {addRoleCanSeeCosts ? 'Sees Supplier & Unit Costs' : 'Supplier & Unit Costs Hidden'}
                  </StatusBadge>
                  <StatusBadge tone="info">
                    {(permissionsByRole.get(newRole) ?? []).length || addRoleSpec.permissions.length} Permissions
                  </StatusBadge>
                </div>
              </div>

              <div className="mt-4 grid gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-line bg-surface p-4 text-xs">
                  <div className="font-semibold text-ink">What this role can do</div>
                  <ul className="mt-2 space-y-1.5 text-ink-muted">
                    {addRoleSpec.keyResponsibilities.map((item) => (
                      <li key={item} className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 border-t border-line pt-2.5">
                    <div className="text-[11px] font-semibold text-ink">Admin Sections Accessible</div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {addRoleSpec.canAccessPages.map((pg) => (
                        <span
                          key={pg}
                          className="rounded-md border border-line bg-surface-soft px-2 py-0.5 text-[11px] font-medium text-ink"
                        >
                          {pg}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-line bg-surface p-4 text-xs">
                  <div className="font-semibold text-ink">Built-in Restrictions &amp; Safeguards</div>
                  <ul className="mt-2 space-y-1.5 text-ink-muted">
                    {addRoleSpec.restrictions.map((item) => (
                      <li key={item} className="flex items-start gap-1.5">
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {selectedAddRolePerms.length > 0 && (
                <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {selectedAddRolePerms.map(([mod, perms]) => (
                    <div key={mod} className="rounded-lg border border-line bg-surface p-3.5 text-xs">
                      <div className="font-semibold text-ink">{MODULE_LABELS[mod] || mod}</div>
                      <ul className="mt-2 space-y-1 text-ink-muted">
                        {perms.map((p) => (
                          <li key={p.code} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                            <span>{p.description}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                value={newStaffCode}
                onChange={(e) => setNewStaffCode(e.target.value)}
                placeholder="Optional Staff Code (auto-generated if blank)"
                className={`${INPUT_CLASS} font-mono-tabular max-w-xs`}
              />
              <Button type="submit" loading={promoting}>
                <UserPlus className="h-4 w-4" />
                <span>Grant Access &amp; Assign Role</span>
              </Button>
            </div>
          </form>
        </SectionCard>
      )}

      {/* 2. LIVE STAFF DIRECTORY WITH ROLE & MULTI-WAREHOUSE SCOPE CONTROLS */}
      {secTab === 'team' && canReadRbac && (
        <SectionCard
          title={`Staff Directory (${data?.staffList.length ?? 0})`}
          description="Assign roles, grant access to one or more warehouse locations, or deactivate accounts immediately. The last active Owner is protected from accidental lockout."
        >
          {(data?.staffList ?? []).length === 0 ? (
            <p className="text-sm text-ink-muted">No staff records found.</p>
          ) : (
            <div className="divide-y divide-line">
              {(data?.staffList ?? []).map((st) => {
                const currentRoles = (st.staff_roles ?? []).map((r) => r.role_code);
                const candidateRole = addRoleByStaffId[st.id] ?? 'ops_catalog_manager';
                const sodConflict = detectIncompatibleRoleAssignment([...currentRoles, candidateRole]);
                const assignedWarehouses = (st.staff_warehouse_scopes ?? [])
                  .map((ws) => ws.warehouses)
                  .filter((w): w is { id: string; code: string; name: string } => Boolean(w));
                const unassignedWarehouses = activeWarehouses.filter(
                  (w) => !assignedWarehouses.some((aw) => aw.id === w.id)
                );
                const candidateWhId = addWhByStaffId[st.id] ?? unassignedWarehouses[0]?.id ?? '';

                return (
                  <div key={st.id} className="space-y-3 py-4 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-ink">
                            {st.profile?.full_name || st.profile?.email || 'Staff Account'}
                          </span>
                          <span className="font-mono-tabular rounded bg-surface-soft px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
                            {st.staff_code}
                          </span>
                          <StatusBadge tone={st.is_active ? 'success' : 'danger'}>
                            {st.is_active ? 'Active' : 'Deactivated'}
                          </StatusBadge>
                        </div>
                        <div className="mt-0.5 text-xs text-ink-muted">
                          {st.job_title} · {st.profile?.email}
                        </div>

                        {/* Roles row */}
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-medium text-ink-muted">Roles:</span>
                          {currentRoles.length === 0 ? (
                            <span className="text-[11px] text-amber-600">No roles assigned</span>
                          ) : (
                            currentRoles.map((rc) => (
                              <span
                                key={rc}
                                className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-surface-soft px-2.5 py-0.5 text-[11px] font-semibold text-ink"
                              >
                                <span>{ROLE_TEMPLATES[rc]?.label || rc}</span>
                                {canManageRbac && (
                                  <button
                                    type="button"
                                    aria-label={`Remove ${rc}`}
                                    disabled={busyStaffId === st.id}
                                    onClick={() => void handleStaffAction(st.id, 'remove_role', rc)}
                                    className="text-ink-muted hover:text-red-600"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </span>
                            ))
                          )}
                        </div>

                        {/* Warehouses row */}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-medium text-ink-muted">Warehouses:</span>
                          {assignedWarehouses.length === 0 ? (
                            <span className="text-[11px] text-ink-muted">Not scoped to a specific hub</span>
                          ) : (
                            assignedWarehouses.map((wh) => (
                              <span
                                key={wh.id}
                                className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-tint px-2.5 py-0.5 text-[11px] font-semibold text-accent"
                              >
                                <MapPin className="h-3 w-3" />
                                <span>{wh.name}</span>
                                {canManageRbac && (
                                  <button
                                    type="button"
                                    aria-label={`Remove ${wh.code}`}
                                    disabled={busyStaffId === st.id}
                                    onClick={() => void handleStaffWarehouseScope(st.id, wh.id, 'remove')}
                                    className="text-accent/70 hover:text-red-600"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      {canManageRbac && (
                        <div className="flex flex-col items-end gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={candidateRole}
                              onChange={(e) => {
                                const code = e.target.value as StaffRoleCode;
                                setAddRoleByStaffId((prev) => ({ ...prev, [st.id]: code }));
                                setPreviewRoleCode(code);
                              }}
                              className="rounded-lg border border-line-strong bg-surface-soft px-2.5 py-1.5 text-xs text-ink"
                            >
                              {roleList.map((r) => (
                                <option key={r.code} value={r.code}>
                                  + {r.name}
                                </option>
                              ))}
                            </select>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={Boolean(sodConflict) || currentRoles.includes(candidateRole)}
                              loading={busyStaffId === st.id}
                              onClick={() => void handleStaffAction(st.id, 'add_role', candidateRole)}
                            >
                              Assign Role
                            </Button>
                            {st.is_active ? (
                              <Button
                                size="sm"
                                variant="danger"
                                loading={busyStaffId === st.id}
                                onClick={() => void handleStaffAction(st.id, 'deactivate')}
                              >
                                <UserX className="h-3.5 w-3.5" />
                                <span>Deactivate</span>
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={busyStaffId === st.id}
                                onClick={() => void handleStaffAction(st.id, 'reactivate')}
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>Reactivate</span>
                              </Button>
                            )}
                          </div>

                          {unassignedWarehouses.length > 0 && (
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={candidateWhId}
                                onChange={(e) =>
                                  setAddWhByStaffId((prev) => ({ ...prev, [st.id]: e.target.value }))
                                }
                                className="rounded-lg border border-line-strong bg-surface-soft px-2.5 py-1.5 text-xs text-ink"
                              >
                                {unassignedWarehouses.map((w) => (
                                  <option key={w.id} value={w.id}>
                                    + {w.name} ({w.city})
                                  </option>
                                ))}
                              </select>
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={busyStaffId === st.id}
                                onClick={() => void handleStaffWarehouseScope(st.id, candidateWhId, 'add')}
                              >
                                <Building2 className="h-3.5 w-3.5" />
                                <span>Add Hub</span>
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {canManageRbac && sodConflict && (
                      <div className="flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>{sodConflict}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* 3. COMPLETE GUIDE TO ALL ERP ROLES */}
      {secTab === 'roles' && (
        <div className="space-y-6">
          <SectionCard
            title={`All ${roleList.length} ERP Roles Explained`}
            description="Every role is built around clear job duties and anti-fraud controls. Click any role card below to inspect its exact menu access, restrictions, and permission list."
          >
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {ORDERED_ROLE_CODES.map((code) => {
                const spec = ROLE_TEMPLATES[code];
                const seesCosts = canViewCostAndSupplierData([code]);
                const active = previewRoleCode === code;
                const permCount = (permissionsByRole.get(code) ?? []).length || spec.permissions.length;

                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setPreviewRoleCode(code)}
                    className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                      active
                        ? 'border-accent bg-tint/40 ring-1 ring-accent'
                        : 'border-line bg-surface hover:border-line-strong'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-ink">{spec.label}</h3>
                        <StatusBadge tone={seesCosts ? 'warning' : 'success'}>
                          {seesCosts ? 'Sees Costs' : 'Costs Hidden'}
                        </StatusBadge>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-ink-muted">{spec.description}</p>
                      <div className="mt-2.5 text-[11px] text-ink-muted">
                        <span className="font-semibold text-ink">Best for:</span> {spec.bestFor}
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[11px] font-semibold">
                      <span className="text-ink-muted">
                        {code === 'owner' ? 'Full Access' : `${permCount} Permissions`}
                      </span>
                      <span className="text-accent">{active ? 'Inspecting below' : 'Inspect access ->'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </SectionCard>

          <SectionCard
            title={`Detailed Breakdown: ${previewRoleSpec.label}`}
            description={previewRoleSpec.description}
            headerAction={
              <StatusBadge tone={previewCanSeeCosts ? 'warning' : 'success'}>
                {previewCanSeeCosts ? 'Can View Supplier & Unit Costs' : 'Supplier & Unit Costs Strictly Hidden'}
              </StatusBadge>
            }
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface-soft p-4 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-ink">
                  <ShieldCheck className="h-4 w-4 text-accent" />
                  <span>Key Responsibilities</span>
                </div>
                <ul className="mt-2.5 space-y-1.5 text-ink-muted">
                  {previewRoleSpec.keyResponsibilities.map((r) => (
                    <li key={r} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 border-t border-line pt-3">
                  <div className="font-semibold text-ink">Admin Menus Visible</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {previewRoleSpec.canAccessPages.map((pg) => (
                      <span
                        key={pg}
                        className="rounded-md border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink"
                      >
                        {pg}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface-soft p-4 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-ink">
                  <Lock className="h-4 w-4 text-amber-600" />
                  <span>What This Role Cannot Do</span>
                </div>
                <ul className="mt-2.5 space-y-1.5 text-ink-muted">
                  {previewRoleSpec.restrictions.map((r) => (
                    <li key={r} className="flex items-start gap-1.5">
                      <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {explorerRolePerms.length > 0 && (
              <div className="mt-5">
                <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Database-Enforced Permissions by Module
                </div>
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {explorerRolePerms.map(([mod, perms]) => (
                    <div key={mod} className="rounded-xl border border-line bg-surface p-3.5 text-xs">
                      <div className="font-semibold text-ink">{MODULE_LABELS[mod] || mod}</div>
                      <ul className="mt-2 space-y-1.5 text-[11px] text-ink-muted">
                        {perms.map((p) => (
                          <li key={p.code} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                            <span>{p.description}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Built-In Role SOP & Daily Playbook (Owner-Editable) */}
            {(() => {
              const liveSop = (data?.roleSops ?? []).find((s) => s.role_code === previewRoleCode);
              const draft = sopDraftByRole[previewRoleCode] ?? {
                checklist: (liveSop?.daily_checklist ?? []).join('\n'),
                slas: (liveSop?.sla_targets ?? []).join('\n'),
                cadence: liveSop?.reporting_cadence ?? '',
              };
              return (
                <div className="mt-6 border-t border-line pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-ink">
                      <ClipboardCheck className="h-4 w-4 text-accent" />
                      <span>Standard Operating Procedure (Shown on Staff Dashboard)</span>
                    </div>
                    {canManageRbac && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={savingSop}
                        onClick={() => void handleSaveRoleSop(previewRoleCode)}
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>Save SOP</span>
                      </Button>
                    )}
                  </div>
                  <div className="mt-3 grid gap-4 md:grid-cols-2">
                    <div>
                      <label className={LABEL_CLASS}>Daily Shift Checklist (One item per line)</label>
                      <textarea
                        rows={4}
                        readOnly={!canManageRbac}
                        value={draft.checklist}
                        onChange={(e) =>
                          setSopDraftByRole((prev) => ({
                            ...prev,
                            [previewRoleCode]: { ...draft, checklist: e.target.value },
                          }))
                        }
                        className={TEXTAREA_CLASS}
                      />
                    </div>
                    <div className="space-y-3">
                      <div>
                        <label className={LABEL_CLASS}>SLA Targets (One item per line)</label>
                        <textarea
                          rows={2}
                          readOnly={!canManageRbac}
                          value={draft.slas}
                          onChange={(e) =>
                            setSopDraftByRole((prev) => ({
                              ...prev,
                              [previewRoleCode]: { ...draft, slas: e.target.value },
                            }))
                          }
                          className={TEXTAREA_CLASS}
                        />
                      </div>
                      <div>
                        <label className={LABEL_CLASS}>Reporting Cadence</label>
                        <input
                          type="text"
                          readOnly={!canManageRbac}
                          value={draft.cadence}
                          onChange={(e) =>
                            setSopDraftByRole((prev) => ({
                              ...prev,
                              [previewRoleCode]: { ...draft, cadence: e.target.value },
                            }))
                          }
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </SectionCard>
        </div>
      )}

      {/* 4. MULTI-WAREHOUSE & LOCATIONS MANAGER */}
      {secTab === 'warehouses' && (
        <div className="space-y-6">
          {isOwner && (
            <SectionCard
              title="Add Warehouse Location"
              description="Open hubs in additional cities or states (for example Abuja, Port Harcourt, Kano, or Ibadan). Standard vault, QA, dispatch, and accessory bins are created automatically."
            >
              <form onSubmit={handleCreateWarehouse} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className={LABEL_CLASS}>Warehouse Code</label>
                    <input
                      type="text"
                      required
                      value={whCode}
                      onChange={(e) => setWhCode(e.target.value)}
                      placeholder="ABJ-HUB-01"
                      className={`${INPUT_CLASS} font-mono-tabular uppercase`}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>Hub Name</label>
                    <input
                      type="text"
                      required
                      value={whName}
                      onChange={(e) => setWhName(e.target.value)}
                      placeholder="Abuja Wuse II Hub"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>City</label>
                    <input
                      type="text"
                      required
                      value={whCity}
                      onChange={(e) => setWhCity(e.target.value)}
                      placeholder="Abuja"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className={LABEL_CLASS}>State</label>
                    <input
                      type="text"
                      required
                      value={whState}
                      onChange={(e) => setWhState(e.target.value)}
                      placeholder="FCT"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className={LABEL_CLASS}>Street Address (Shown for Pickup)</label>
                    <input
                      type="text"
                      required
                      value={whAddress}
                      onChange={(e) => setWhAddress(e.target.value)}
                      placeholder="Suite 14, Aminu Kano Crescent, Wuse II, Abuja"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface-soft px-3.5 py-2.5 text-xs font-medium text-ink">
                      <input
                        type="checkbox"
                        checked={whCentral}
                        onChange={(e) => setWhCentral(e.target.checked)}
                      />
                      <span>Set as Primary Central Hub</span>
                    </label>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" loading={savingWh}>
                    <Plus className="h-4 w-4" />
                    <span>Create Warehouse &amp; Standard Bins</span>
                  </Button>
                </div>
              </form>
            </SectionCard>
          )}

          <SectionCard
            title={`Configured Warehouses & Pickup Hubs (${data?.warehouses.length ?? 0})`}
            description="Active warehouses appear as pickup hub choices for buyers at checkout and as inventory destinations during intake, picking, and transfers."
          >
            {(data?.warehouses ?? []).length === 0 ? (
              <p className="text-sm text-ink-muted">No warehouses configured yet.</p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {(data?.warehouses ?? []).map((wh) => (
                  <div
                    key={wh.id}
                    className="flex flex-col justify-between rounded-xl border border-line bg-surface-soft p-4 text-sm"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <MapPin className="h-4 w-4 text-accent" />
                          <span className="font-semibold text-ink">{wh.name}</span>
                          <span className="font-mono-tabular rounded bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
                            {wh.code}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {wh.is_central_hub && <StatusBadge tone="info">Primary Hub</StatusBadge>}
                          <StatusBadge tone={wh.is_active ? 'success' : 'neutral'}>
                            {wh.is_active ? 'Active' : 'Paused'}
                          </StatusBadge>
                        </div>
                      </div>
                      <p className="mt-2 text-xs text-ink-muted">{wh.address}</p>
                      <div className="mt-1.5 text-xs text-ink-muted">
                        {wh.city}, {wh.state} · {(wh.warehouse_bins ?? []).length} storage bins configured
                      </div>
                    </div>

                    {isOwner && (
                      <div className="mt-4 flex justify-end border-t border-line pt-3">
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={busyWhId === wh.id}
                          onClick={() => void handleToggleWarehouse(wh)}
                        >
                          <Power className="h-3.5 w-3.5" />
                          <span>{wh.is_active ? 'Pause Warehouse' : 'Activate Warehouse'}</span>
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* 5. GOVERNANCE & CORPORATE TAX PROFILE */}
      {secTab === 'company' && canManageRbac && (
        <SectionCard title="Company Profile, Approvals & VAT Settings">
          <form onSubmit={handleSaveGovernance} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className={LABEL_CLASS}>Approval Policy</label>
                <select
                  value={govMode}
                  onChange={(e) => setGovMode(e.target.value as GovernanceMode)}
                  className={SELECT_CLASS}
                >
                  <option value="solo_owner_mode">Owner Single Approval</option>
                  <option value="dual_control_mode">Strict Two-Person Approval</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLASS}>VAT Policy</label>
                <select
                  value={vatMode}
                  onChange={(e) => setVatMode(e.target.value as VatMode)}
                  className={SELECT_CLASS}
                >
                  <option value="standard_7_5">Standard 7.5% VAT</option>
                  <option value="small_company_exempt">0% Small Business Exempt</option>
                </select>
              </div>
              <div>
                <label className={LABEL_CLASS}>Registered Legal Name</label>
                <input
                  type="text"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>CAC Number</label>
                <input
                  type="text"
                  value={cacNumber}
                  onChange={(e) => setCacNumber(e.target.value)}
                  placeholder="RC-XXXXXXX"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Tax Identification Number (TIN)</label>
                <input
                  type="text"
                  value={tinNumber}
                  onChange={(e) => setTinNumber(e.target.value)}
                  placeholder="XXXXXXXX-0001"
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
              <div>
                <label className={LABEL_CLASS}>Head Office Address</label>
                <input
                  type="text"
                  value={hubAddress}
                  onChange={(e) => setHubAddress(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <Button type="submit">Save Company Settings</Button>
            </div>
          </form>
        </SectionCard>
      )}

      {/* 6. AUTHENTICATOR APP MFA */}
      {secTab === 'company' && (
        <SectionCard
          title="Authenticator App Two-Factor Security"
          description="Recommended for Owner and Finance accounts using Google Authenticator or 1Password."
          headerAction={
            !totpQr ? (
              <Button variant="secondary" size="sm" onClick={() => void handleEnrollTotp()}>
                <KeyRound className="h-4 w-4" />
                <span>Set Up Authenticator</span>
              </Button>
            ) : undefined
          }
        >
          {totpQr ? (
            <form onSubmit={handleVerifyTotp} className="flex flex-wrap items-center gap-5">
              <img src={totpQr} alt="Authenticator QR Code" className="h-36 w-36 rounded-lg border border-line bg-white p-2" />
              <div className="space-y-2.5">
                <div className="text-sm text-ink-muted">Scan this QR code in your authenticator app, then enter the 6-digit code:</div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className={`${INPUT_CLASS} font-mono-tabular w-36 text-center font-semibold tracking-widest`}
                  />
                  <Button type="submit">Verify</Button>
                </div>
              </div>
            </form>
          ) : (
            <p className="text-sm text-ink-muted">
              Adds a 6-digit app code check for sensitive owner and finance approvals.
            </p>
          )}
        </SectionCard>
      )}

      {/* 7. ACTIVITY & AUDIT LOG */}
      {secTab === 'audit' && (
        <SectionCard title={`Recent Activity Log (${data?.logs.length ?? 0})`}>
          {(data?.logs ?? []).length === 0 ? (
            <p className="text-sm text-ink-muted">No activity recorded yet.</p>
          ) : (
            <div className="divide-y divide-line text-xs">
              {(data?.logs ?? []).map((entry: Record<string, string | number | boolean>) => (
                <div key={String(entry.id)} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-ink">
                        {String(entry.action).replace(/_/g, ' ')}
                      </span>
                      <StatusBadge tone="neutral">{String(entry.entity_table).replace(/_/g, ' ')}</StatusBadge>
                      {entry.solo_owner_override && (
                        <StatusBadge tone="warning">Owner Override</StatusBadge>
                      )}
                    </div>
                    {entry.reason && <div className="text-xs text-ink-muted">{String(entry.reason)}</div>}
                  </div>
                  <span className="text-xs text-ink-muted">
                    {new Date(String(entry.created_at)).toLocaleString('en-NG')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}
    </div>
  );
};
