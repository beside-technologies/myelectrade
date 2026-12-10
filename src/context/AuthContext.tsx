import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase.ts';
import type {
  OrganizationRow,
  ProfileRow,
  StaffRoleCode,
  StaffRow,
} from '../lib/database.types.ts';
import { clearPendingOtpEmail } from '../lib/authValidation.ts';
import { staffHasPermission } from '../lib/rbac.ts';

interface AuthContextValue {
  configured: boolean;
  isLoading: boolean;
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  organization: OrganizationRow | null;
  staffMember: StaffRow | null;
  staffRoles: StaffRoleCode[];
  isStaff: boolean;
  hasPermission: (permission: string) => boolean;
  needsOnboarding: boolean;
  authError: string | null;
  refreshAccountData: () => Promise<void>;
  signOut: () => Promise<void>;
  signOutAllDevices: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const configured = isSupabaseConfigured();
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(!configured);
  const [accountLoadedForUserId, setAccountLoadedForUserId] = useState<string | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [organization, setOrganization] = useState<OrganizationRow | null>(null);
  const [staffMember, setStaffMember] = useState<StaffRow | null>(null);
  const [staffRoles, setStaffRoles] = useState<StaffRoleCode[]>([]);
  const [authError, setAuthError] = useState<string | null>(null);

  const user = session?.user ?? null;

  const loadAccountData = useCallback(async (userId: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setAuthError(null);

    try {
      const [profileRes, orgRes, staffRes] = await Promise.all([
        supabase
          .from('profiles')
          .select(
            'id, email, full_name, phone, whatsapp_phone, city, state, account_type, max_open_unpaid_orders, max_hold_units, hold_priority_suspended_until, onboarding_completed_at, created_at, updated_at'
          )
          .eq('id', userId)
          .maybeSingle(),
        supabase
          .from('organizations')
          .select(
            'id, owner_user_id, legal_name, trading_name, cac_number, tin, business_address, city, state, kyb_status, avg_reorder_interval_days, last_order_at, created_at'
          )
          .eq('owner_user_id', userId)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('staff')
          .select('id, user_id, staff_code, job_title, is_active, mfa_enforced, staff_roles(role_code)')
          .eq('user_id', userId)
          .eq('is_active', true)
          .maybeSingle(),
      ]);

      if (profileRes.error) {
        setAuthError(profileRes.error.message);
      } else {
        setProfile((profileRes.data as ProfileRow | null) ?? null);
      }

      if (!orgRes.error) {
        setOrganization((orgRes.data as OrganizationRow | null) ?? null);
      }

      if (!staffRes.error && staffRes.data) {
        const raw = staffRes.data as StaffRow & { staff_roles?: Array<{ role_code: StaffRoleCode }> };
        setStaffMember({
          id: raw.id,
          user_id: raw.user_id,
          staff_code: raw.staff_code,
          job_title: raw.job_title,
          is_active: raw.is_active,
          mfa_enforced: raw.mfa_enforced,
        });
        setStaffRoles((raw.staff_roles ?? []).map((r) => r.role_code));
      } else {
        setStaffMember(null);
        setStaffRoles([]);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to load account details.');
    } finally {
      setAccountLoadedForUserId(userId);
    }
  }, []);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setSessionLoaded(true);
      return;
    }

    let active = true;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setAuthError(error.message);
        setSession(data.session ?? null);
        setSessionLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setAuthError(err instanceof Error ? err.message : 'Failed to verify active session.');
        setSessionLoaded(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession ?? null);
      setSessionLoaded(true);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!sessionLoaded) return;
    if (!user) {
      setProfile(null);
      setOrganization(null);
      setStaffMember(null);
      setStaffRoles([]);
      setAccountLoadedForUserId(null);
      setAuthError(null);
      return;
    }
    void loadAccountData(user.id);
  }, [sessionLoaded, user, loadAccountData]);

  const refreshAccountData = useCallback(async () => {
    if (!user) return;
    await loadAccountData(user.id);
  }, [user, loadAccountData]);

  const signOut = useCallback(async () => {
    const supabase = getSupabaseClient();
    clearPendingOtpEmail();
    if (supabase) await supabase.auth.signOut({ scope: 'local' });
    setSession(null);
    setProfile(null);
    setOrganization(null);
    setStaffMember(null);
    setStaffRoles([]);
    setAccountLoadedForUserId(null);
  }, []);

  const signOutAllDevices = useCallback(async () => {
    const supabase = getSupabaseClient();
    clearPendingOtpEmail();
    if (supabase) await supabase.auth.signOut({ scope: 'global' });
    setSession(null);
    setProfile(null);
    setOrganization(null);
    setStaffMember(null);
    setStaffRoles([]);
    setAccountLoadedForUserId(null);
  }, []);

  const hasPermission = useCallback(
    (permission: string) => staffHasPermission(staffRoles, permission),
    [staffRoles]
  );

  const isLoading = !sessionLoaded || (Boolean(user) && accountLoadedForUserId !== user?.id);
  const isStaff = Boolean(staffMember?.is_active && staffRoles.length > 0);
  const needsOnboarding = Boolean(
    user && accountLoadedForUserId === user.id && !profile?.onboarding_completed_at
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      configured,
      isLoading,
      session,
      user,
      profile,
      organization,
      staffMember,
      staffRoles,
      isStaff,
      hasPermission,
      needsOnboarding,
      authError,
      refreshAccountData,
      signOut,
      signOutAllDevices,
    }),
    [
      configured,
      isLoading,
      session,
      user,
      profile,
      organization,
      staffMember,
      staffRoles,
      isStaff,
      hasPermission,
      needsOnboarding,
      authError,
      refreshAccountData,
      signOut,
      signOutAllDevices,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
