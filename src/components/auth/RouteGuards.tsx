import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { StateBlock } from '../ui/StateBlock.tsx';

export const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isLoading, user, needsOnboarding } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20">
        <StateBlock mode="loading" title="Checking your session" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/app/sign-in" state={{ from: location.pathname }} replace />;
  }

  if (needsOnboarding && location.pathname !== '/app/onboarding') {
    return <Navigate to="/app/onboarding" replace />;
  }

  return <>{children}</>;
};

export const RequireStaff: React.FC<{
  children: React.ReactNode;
  permission?: string;
  anyPermissions?: string[];
}> = ({ children, permission, anyPermissions }) => {
  const { isLoading, user, isStaff, hasPermission } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20">
        <StateBlock mode="loading" title="Verifying staff credentials" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/app/sign-in" state={{ from: location.pathname }} replace />;
  }

  if (!isStaff) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20">
        <StateBlock
          mode="error"
          title="Staff access required"
          description="This route is restricted to active MyElectrade ERP personnel assigned by the Owner."
        />
      </div>
    );
  }

  const allowedSingle = !permission || hasPermission(permission);
  const allowedAny =
    !anyPermissions || anyPermissions.length === 0 || anyPermissions.some((p) => hasPermission(p));

  if (!allowedSingle || !allowedAny) {
    const needed = permission || (anyPermissions ?? []).join(' or ');
    return (
      <div className="mx-auto max-w-xl px-4 py-20">
        <StateBlock
          mode="error"
          title="Permission restricted"
          description={`Your current role template does not grant ${needed}.`}
        />
      </div>
    );
  }

  return <>{children}</>;
};
