import { describe, expect, it } from 'vitest';
import {
  canApproveGovernanceAction,
  canViewCostAndSupplierData,
  detectIncompatibleRoleAssignment,
  ORDERED_ROLE_CODES,
  ROLE_TEMPLATES,
  staffHasPermission,
} from '../src/lib/rbac.ts';

describe('Enterprise Permission RBAC, Cost Masking & Progressive Governance', () => {
  it('masks supplier vault and landed cost data from Warehouse, QA, Support, Dispatch, Branch, and Ops roles', () => {
    expect(canViewCostAndSupplierData(['warehouse_supervisor'])).toBe(false);
    expect(canViewCostAndSupplierData(['qa_repair_tech'])).toBe(false);
    expect(canViewCostAndSupplierData(['ops_catalog_manager'])).toBe(false);
    expect(canViewCostAndSupplierData(['customer_support_rep'])).toBe(false);
    expect(canViewCostAndSupplierData(['dispatch_logistics_officer'])).toBe(false);
    expect(canViewCostAndSupplierData(['branch_manager'])).toBe(false);
    expect(canViewCostAndSupplierData(['marketing_growth_manager'])).toBe(false);
    expect(staffHasPermission(['marketing_growth_manager'], 'crm:marketing:manage')).toBe(true);
    expect(staffHasPermission(['marketing_growth_manager'], 'finance:payment:confirm')).toBe(false);
    expect(staffHasPermission(['warehouse_supervisor'], 'procurement:vault:read')).toBe(false);
    expect(staffHasPermission(['customer_support_rep'], 'catalog:product:write')).toBe(false);
    expect(staffHasPermission(['customer_support_rep'], 'crm:support:reply')).toBe(true);
    expect(staffHasPermission(['dispatch_logistics_officer'], 'wms:dispatch:handover')).toBe(true);
    expect(staffHasPermission(['dispatch_logistics_officer'], 'wms:bin:manage')).toBe(false);

    expect(canViewCostAndSupplierData(['owner'])).toBe(true);
    expect(canViewCostAndSupplierData(['finance_controller'])).toBe(true);
    expect(canViewCostAndSupplierData(['procurement_manager'])).toBe(true);
    expect(canViewCostAndSupplierData(['auditor_readonly'])).toBe(true);
  });

  it('blocks incompatible Segregation of Duties role combinations for non-owners', () => {
    const conflict = detectIncompatibleRoleAssignment([
      'warehouse_supervisor',
      'finance_controller',
    ]);
    expect(conflict).toContain('Segregation of Duties conflict');
    expect(
      detectIncompatibleRoleAssignment(['dispatch_logistics_officer', 'finance_controller'])
    ).toContain('Segregation of Duties conflict');
    expect(
      detectIncompatibleRoleAssignment(['branch_manager', 'finance_controller'])
    ).toContain('Segregation of Duties conflict');
    expect(detectIncompatibleRoleAssignment(['owner', 'warehouse_supervisor'])).toBeNull();
    expect(detectIncompatibleRoleAssignment(['ops_catalog_manager'])).toBeNull();
    expect(detectIncompatibleRoleAssignment(['customer_support_rep'])).toBeNull();
  });

  it('enforces solo_owner_mode step-up override vs strict dual_control_mode', () => {
    const soloWithoutOtp = canApproveGovernanceAction({
      mode: 'solo_owner_mode',
      createdByUserId: 'owner-1',
      approverUserId: 'owner-1',
      approverRoles: ['owner'],
      stepUpOtpVerified: false,
      reason: 'Initial launch PO approval',
    });
    expect(soloWithoutOtp.allowed).toBe(false);

    const soloValid = canApproveGovernanceAction({
      mode: 'solo_owner_mode',
      createdByUserId: 'owner-1',
      approverUserId: 'owner-1',
      approverRoles: ['owner'],
      stepUpOtpVerified: true,
      reason: 'Solo founder initial launch approval',
    });
    expect(soloValid).toEqual({ allowed: true, soloOwnerOverride: true });

    const dualSelfBlocked = canApproveGovernanceAction({
      mode: 'dual_control_mode',
      createdByUserId: 'owner-1',
      approverUserId: 'owner-1',
      approverRoles: ['owner'],
      stepUpOtpVerified: true,
      reason: 'Trying self approval under dual control',
    });
    expect(dualSelfBlocked.allowed).toBe(false);

    const dualSecondApprover = canApproveGovernanceAction({
      mode: 'dual_control_mode',
      createdByUserId: 'proc-1',
      approverUserId: 'fin-1',
      approverRoles: ['finance_controller'],
      stepUpOtpVerified: false,
      reason: 'Second approver sign-off',
    });
    expect(dualSecondApprover).toEqual({ allowed: true, soloOwnerOverride: false });
  });

  it('documents plain-English purpose, menus, responsibilities, and restrictions for all 11 official roles', () => {
    expect(ORDERED_ROLE_CODES.length).toBe(11);
    for (const code of ORDERED_ROLE_CODES) {
      const role = ROLE_TEMPLATES[code];
      expect(role.label.length).toBeGreaterThan(3);
      expect(role.description.length).toBeGreaterThan(20);
      expect(role.bestFor.length).toBeGreaterThan(10);
      expect(role.canAccessPages.length).toBeGreaterThanOrEqual(2);
      expect(role.keyResponsibilities.length).toBeGreaterThanOrEqual(3);
      expect(role.restrictions.length).toBeGreaterThanOrEqual(1);
    }
  });
});
