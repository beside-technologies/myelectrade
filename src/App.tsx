import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { CartProvider } from './context/CartContext.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import { CookieConsentBanner } from './components/ui/CookieConsentBanner.tsx';
import { RequireAuth, RequireStaff } from './components/auth/RouteGuards.tsx';
import { PublicLayout } from './layouts/PublicLayout.tsx';
import { AppLayout } from './layouts/AppLayout.tsx';
import { AdminLayout } from './layouts/AdminLayout.tsx';
import { HomePage } from './pages/public/HomePage.tsx';
import { CatalogPage } from './pages/public/CatalogPage.tsx';
import { ProductDetailPage } from './pages/public/ProductDetailPage.tsx';
import { VerifyDevicePage } from './pages/public/VerifyDevicePage.tsx';
import { PrivacyPage, TermsPage, WarrantyPolicyPage } from './pages/public/LegalPages.tsx';
import { OnboardingPage, SignInPage, VerifyOtpPage } from './pages/app/AuthPages.tsx';
import {
  DealerAccountPage,
  DealerCartCheckoutPage,
  DealerDashboardPage,
  DealerOrderDetailPage,
  DealerOrdersPage,
  DealerWarrantyPage,
} from './pages/app/DealerPortalPages.tsx';
import {
  DealerMessagesPage,
  DealerNotificationsPage,
} from './pages/app/DealerCommunicationPages.tsx';
import {
  AdminAccountingAnalyticsPage,
  AdminCatalogFxPage,
  AdminCrmWarrantyPage,
  AdminDashboardPage,
  AdminMarketingPage,
  AdminMessagesPage,
  AdminPaymentsNrsPage,
  AdminProcurementPage,
  AdminSecurityRbacPage,
  AdminWmsPage,
} from './pages/admin/AdminErpPages.tsx';

const ClientGuidePage = lazy(() =>
  import('./pages/public/ClientGuidePage.tsx').then((m) => ({ default: m.ClientGuidePage }))
);
const AdminGuidePage = lazy(() =>
  import('./pages/admin/AdminGuidePage.tsx').then((m) => ({ default: m.AdminGuidePage }))
);
const GroupBuyPage = lazy(() =>
  import('./pages/public/GroupBuyPage.tsx').then((m) => ({ default: m.GroupBuyPage }))
);

const GuideFallback: React.FC = () => (
  <div className="mx-auto flex min-h-[50vh] max-w-4xl items-center justify-center px-4 text-sm text-ink-muted">
    Loading interactive guide...
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

export const App: React.FC = () => (
  <ErrorBoundary>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <CartProvider>
            <BrowserRouter>
              <Routes>
                {/* Public Wholesale Storefront */}
                <Route element={<PublicLayout />}>
                  <Route path="/" element={<HomePage />} />
                  <Route path="/catalog" element={<CatalogPage />} />
                  <Route path="/catalog/:slug" element={<ProductDetailPage />} />
                  <Route
                    path="/group-buy"
                    element={
                      <Suspense fallback={<GuideFallback />}>
                        <GroupBuyPage />
                      </Suspense>
                    }
                  />
                  <Route
                    path="/group-buy/:poolCode"
                    element={
                      <Suspense fallback={<GuideFallback />}>
                        <GroupBuyPage />
                      </Suspense>
                    }
                  />
                  <Route path="/verify" element={<VerifyDevicePage />} />
                  <Route
                    path="/guide"
                    element={
                      <Suspense fallback={<GuideFallback />}>
                        <ClientGuidePage />
                      </Suspense>
                    }
                  />
                  <Route path="/warranty-policy" element={<WarrantyPolicyPage />} />
                  <Route path="/terms" element={<TermsPage />} />
                  <Route path="/privacy" element={<PrivacyPage />} />
                  <Route path="/app/sign-in" element={<SignInPage />} />
                  <Route path="/app/verify" element={<VerifyOtpPage />} />
                </Route>

                {/* Authenticated Dealer Onboarding */}
                <Route
                  path="/app/onboarding"
                  element={
                    <RequireAuth>
                      <OnboardingPage />
                    </RequireAuth>
                  }
                />

                {/* Authenticated Dealer Portal */}
                <Route
                  path="/app"
                  element={
                    <RequireAuth>
                      <AppLayout />
                    </RequireAuth>
                  }
                >
                  <Route index element={<DealerDashboardPage />} />
                  <Route path="cart" element={<DealerCartCheckoutPage />} />
                  <Route path="orders" element={<DealerOrdersPage />} />
                  <Route path="orders/:orderId" element={<DealerOrderDetailPage />} />
                  <Route path="warranty" element={<DealerWarrantyPage />} />
                  <Route path="messages" element={<DealerMessagesPage />} />
                  <Route path="notifications" element={<DealerNotificationsPage />} />
                  <Route path="account" element={<DealerAccountPage />} />
                </Route>

                {/* Permission-Gated Admin ERP & B2B CRM */}
                <Route
                  path="/admin"
                  element={
                    <RequireStaff>
                      <AdminLayout />
                    </RequireStaff>
                  }
                >
                  <Route index element={<AdminDashboardPage />} />
                  <Route
                    path="analytics"
                    element={
                      <RequireStaff>
                        <AdminAccountingAnalyticsPage />
                      </RequireStaff>
                    }
                  />
                  <Route
                    path="marketing"
                    element={
                      <RequireStaff anyPermissions={['crm:marketing:manage', 'security:audit:read']}>
                        <AdminMarketingPage />
                      </RequireStaff>
                    }
                  />
                  <Route
                    path="catalog"
                    element={
                      <RequireStaff anyPermissions={['catalog:product:read', 'catalog:fx:read']}>
                        <AdminCatalogFxPage />
                      </RequireStaff>
                    }
                  />
                  <Route
                    path="procurement"
                    element={
                      <RequireStaff anyPermissions={['wms:inventory:read', 'procurement:po:read']}>
                        <AdminProcurementPage />
                      </RequireStaff>
                    }
                  />
                  <Route
                    path="wms"
                    element={
                      <RequireStaff anyPermissions={['wms:inventory:read', 'wms:dispatch:handover']}>
                        <AdminWmsPage />
                      </RequireStaff>
                    }
                  />
                  <Route
                    path="payments"
                    element={
                      <RequireStaff anyPermissions={['finance:invoice:read', 'orders:order:read']}>
                        <AdminPaymentsNrsPage />
                      </RequireStaff>
                    }
                  />
                  <Route
                    path="crm"
                    element={
                      <RequireStaff anyPermissions={['crm:dealer:read', 'qa:rma:review']}>
                        <AdminCrmWarrantyPage />
                      </RequireStaff>
                    }
                  />
                  <Route
                    path="messages"
                    element={
                      <RequireStaff anyPermissions={['crm:support:reply', 'crm:dealer:read', 'orders:order:read']}>
                        <AdminMessagesPage />
                      </RequireStaff>
                    }
                  />
                  <Route
                    path="security"
                    element={
                      <RequireStaff anyPermissions={['security:audit:read', 'security:rbac:read', 'security:rbac:manage']}>
                        <AdminSecurityRbacPage />
                      </RequireStaff>
                    }
                  />
                  <Route
                    path="guide"
                    element={
                      <RequireStaff>
                        <Suspense fallback={<GuideFallback />}>
                          <AdminGuidePage />
                        </Suspense>
                      </RequireStaff>
                    }
                  />
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              <CookieConsentBanner />
            </BrowserRouter>
          </CartProvider>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </ErrorBoundary>
);

export default App;
