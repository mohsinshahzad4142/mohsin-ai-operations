import { lazy, Suspense, useEffect, useState } from 'react';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { CardSkeleton } from './components/ui/StateViews';
import { ToastProvider } from './components/ui/ToastProvider';
import { AuthSessionProvider, useAuthSession } from './hooks/useAuthSession';
import { useNavigation } from './hooks/useNavigation';
import { DashboardLayout } from './layouts/DashboardLayout';
import { LoginPage } from './pages/auth/LoginPage';
import { authorizedApiFetch } from './services/apiClient';
import type { NavPageId, OperationalNotification } from './types';

const RegisterPage = lazy(() =>
  import('./pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = lazy(() =>
  import('./pages/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
);
const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);
const OverviewPage = lazy(() =>
  import('./pages/OverviewPage').then((m) => ({ default: m.OverviewPage }))
);
const OrdersPage = lazy(() =>
  import('./pages/OrdersPage').then((m) => ({ default: m.OrdersPage }))
);
const OrderCreatePage = lazy(() =>
  import('./pages/OrderCreatePage').then((m) => ({ default: m.OrderCreatePage }))
);
const OrderDetailPage = lazy(() =>
  import('./pages/OrderDetailPage').then((m) => ({ default: m.OrderDetailPage }))
);
const CustomersPage = lazy(() =>
  import('./pages/CustomersPage').then((m) => ({ default: m.CustomersPage }))
);
const CustomerDetailPage = lazy(() =>
  import('./pages/CustomerDetailPage').then((m) => ({ default: m.CustomerDetailPage }))
);
const ProductsPage = lazy(() =>
  import('./pages/ProductsPage').then((m) => ({ default: m.ProductsPage }))
);
const ProductDetailPage = lazy(() =>
  import('./pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage }))
);
const InventoryPage = lazy(() =>
  import('./pages/InventoryPage').then((m) => ({ default: m.InventoryPage }))
);
const AiProcessingPage = lazy(() =>
  import('./pages/AiProcessingPage').then((m) => ({ default: m.AiProcessingPage }))
);
const WorkflowsPage = lazy(() =>
  import('./pages/WorkflowsPage').then((m) => ({ default: m.WorkflowsPage }))
);
const ApprovalsPage = lazy(() =>
  import('./pages/ApprovalsPage').then((m) => ({ default: m.ApprovalsPage }))
);
const AnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);
const ActivityLogsPage = lazy(() =>
  import('./pages/ActivityLogsPage').then((m) => ({ default: m.ActivityLogsPage }))
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);
const ProfileSettingsPage = lazy(() =>
  import('./pages/ProfileSettingsPage').then((m) => ({ default: m.ProfileSettingsPage }))
);
const OrganizationSettingsPage = lazy(() =>
  import('./pages/OrganizationSettingsPage').then((m) => ({
    default: m.OrganizationSettingsPage,
  }))
);

function RouteLoadingFallback() {
  return (
    <div className="space-y-4 p-2">
      <CardSkeleton lines={4} />
      <CardSkeleton lines={3} />
    </div>
  );
}

function WorkspaceRouter() {
  const { activeRoute, routeParams, activeDestination, navigateTo } = useNavigation();
  const {
    isConfigured,
    isLoading,
    isContextLoading,
    session,
    activeOrganization,
    memberships,
    isPasswordRecovery,
  } = useAuthSession();

  const [notifications, setNotifications] = useState<OperationalNotification[]>([]);
  const [sidebarCounts, setSidebarCounts] = useState<{
    pendingApprovals: number;
    reviewQueue: number;
  }>({
    pendingApprovals: 0,
    reviewQueue: 0,
  });

  useEffect(() => {
    if (isPasswordRecovery && activeRoute !== 'reset-password') {
      navigateTo('reset-password', { replace: true });
    }
  }, [isPasswordRecovery, activeRoute, navigateTo]);

  useEffect(() => {
    if (!isConfigured || isLoading || isContextLoading || !session) return;
    if (activeRoute === 'login' || activeRoute === 'register') {
      navigateTo(memberships.length > 0 ? 'overview' : 'onboarding', { replace: true });
    }
  }, [
    isConfigured,
    isLoading,
    isContextLoading,
    session,
    memberships.length,
    activeRoute,
    navigateTo,
  ]);

  useEffect(() => {
    const accessToken = session?.access_token;
    const organizationId = activeOrganization?.id;
    if (!accessToken || !organizationId) {
      setSidebarCounts({ pendingApprovals: 0, reviewQueue: 0 });
      return;
    }

    const controller = new AbortController();
    void authorizedApiFetch<{ pendingApprovals: number; reviewQueue: number }>({
      path: `/api/organizations/${encodeURIComponent(organizationId)}/sidebar-counts`,
      accessToken,
      signal: controller.signal,
    })
      .then((counts) => {
        if (!controller.signal.aborted) {
          setSidebarCounts(counts);
        }
      })
      .catch(() => {
        // Non-blocking sidebar counter badge refresh
      });

    return () => {
      controller.abort();
    };
  }, [session?.access_token, activeOrganization?.id, activeRoute]);

  const handleMarkNotificationRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((item) => (item.id === id ? { ...item, read: true } : item))
    );
  };

  const handleMarkAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
  };

  if (activeRoute === 'login') {
    return <LoginPage onNavigate={navigateTo} />;
  }
  if (activeRoute === 'register') {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <RegisterPage onNavigate={navigateTo} />
      </Suspense>
    );
  }
  if (activeRoute === 'forgot-password') {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <ForgotPasswordPage onNavigate={navigateTo} />
      </Suspense>
    );
  }
  if (activeRoute === 'reset-password') {
    return (
      <Suspense fallback={<RouteLoadingFallback />}>
        <ResetPasswordPage onNavigate={navigateTo} />
      </Suspense>
    );
  }
  if (activeRoute === 'onboarding') {
    return (
      <ProtectedRoute requireOrganization={false} onNavigate={navigateTo}>
        <Suspense fallback={<RouteLoadingFallback />}>
          <OnboardingPage onNavigate={navigateTo} />
        </Suspense>
      </ProtectedRoute>
    );
  }

  const activeWorkspacePage: NavPageId =
    activeRoute === 'overview' ||
    activeRoute === 'orders' ||
    activeRoute === 'order-new' ||
    activeRoute === 'order-detail' ||
    activeRoute === 'customers' ||
    activeRoute === 'customer-detail' ||
    activeRoute === 'products' ||
    activeRoute === 'product-detail' ||
    activeRoute === 'inventory' ||
    activeRoute === 'ai-processing' ||
    activeRoute === 'workflows' ||
    activeRoute === 'approvals' ||
    activeRoute === 'analytics' ||
    activeRoute === 'activity-logs' ||
    activeRoute === 'settings' ||
    activeRoute === 'settings-profile' ||
    activeRoute === 'settings-organization'
      ? activeRoute
      : 'overview';

  const renderWorkspacePage = () => {
    switch (activeWorkspacePage) {
      case 'overview':
        return <OverviewPage onNavigate={navigateTo} />;
      case 'orders':
        return <OrdersPage onNavigate={navigateTo} />;
      case 'order-new':
        return <OrderCreatePage onNavigate={navigateTo} />;
      case 'order-detail':
        return (
          <OrderDetailPage
            orderId={routeParams.orderId ?? ''}
            onNavigate={navigateTo}
          />
        );
      case 'customers':
        return <CustomersPage onNavigate={navigateTo} />;
      case 'customer-detail':
        return (
          <CustomerDetailPage
            customerId={routeParams.customerId ?? ''}
            onNavigate={navigateTo}
          />
        );
      case 'products':
        return <ProductsPage onNavigate={navigateTo} />;
      case 'product-detail':
        return (
          <ProductDetailPage
            productId={routeParams.productId ?? ''}
            onNavigate={navigateTo}
          />
        );
      case 'inventory':
        return <InventoryPage onNavigate={navigateTo} />;
      case 'ai-processing':
        return <AiProcessingPage onNavigate={navigateTo} />;
      case 'workflows':
        return <WorkflowsPage onNavigate={navigateTo} />;
      case 'approvals':
        return <ApprovalsPage onNavigate={navigateTo} />;
      case 'analytics':
        return <AnalyticsPage />;
      case 'activity-logs':
        return <ActivityLogsPage />;
      case 'settings':
        return <SettingsPage onNavigate={navigateTo} />;
      case 'settings-profile':
        return <ProfileSettingsPage onNavigate={navigateTo} />;
      case 'settings-organization':
        return <OrganizationSettingsPage onNavigate={navigateTo} />;
    }
  };

  return (
    <ProtectedRoute requireOrganization onNavigate={navigateTo}>
      <DashboardLayout
        activePage={activeWorkspacePage}
        activeDestination={activeDestination}
        onNavigate={navigateTo}
        notifications={notifications}
        onMarkNotificationRead={handleMarkNotificationRead}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        pendingApprovalsCount={sidebarCounts.pendingApprovals}
        reviewQueueCount={sidebarCounts.reviewQueue}
      >
        <Suspense fallback={<RouteLoadingFallback />}>{renderWorkspacePage()}</Suspense>
      </DashboardLayout>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthSessionProvider>
        <WorkspaceRouter />
      </AuthSessionProvider>
    </ToastProvider>
  );
}
