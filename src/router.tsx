import ExchangesPage from '@/features/exchanges/ExchangesPage'
import ExchangeCreatePage from '@/features/exchanges/ExchangeCreatePage'
import ExchangeDetailPage from '@/features/exchanges/ExchangeDetailPage'
import { DetailListLayout, DetailRoute } from '@/components/ui/DetailRoute'
import { createBrowserRouter, Navigate, useLocation } from 'react-router-dom'
import { inventoryPlanningPath } from '@/features/agent/inventory/inventoryPlanningNavigation'
import { lazy, Suspense } from 'react'
import { useAuth } from '@/context/AuthContext'
import DashboardLayout from '@/layouts/DashboardLayout'
import ProtectedRoute from '@/components/auth/ProtectedRoute'
import RequirePermission from '@/components/auth/RequirePermission'
import RequireRole from '@/components/auth/RequireRole'
import LoginPage from '@/features/auth/LoginPage'
import NotificationsPage from '@/features/notifications/NotificationsPage'
import ForgotPasswordPage from '@/features/auth/ForgotPasswordPage'
import ResetPasswordPage from '@/features/auth/ResetPasswordPage'

// =======================
// ADMIN FEATURES
// =======================
import AdminDashboardPage from '@/features/admin/dashboard/DashboardPage'
import RolesPage from '@/features/admin/roles/RolesPage'
import CategoriesPage from '@/features/admin/products/CategoriesPage'
import BrandsPage from '@/features/admin/products/BrandsPage'
import ProductManagementPage from '@/features/products/ProductManagementPage'
import ActiveIngredientsPage from '@/features/admin/products/ActiveIngredientsPage'
import AiModelsPage from '@/features/admin/ai-models/AiModelsPage'
import AiPolicyConfigsPage from '@/features/admin/ai-models/AiPolicyConfigsPage'
import AiProviderPage from '@/features/admin/ai-models/AiProviderPage'
import AuditLogsPage from '@/features/admin/system/AuditLogsPage'
import SystemMessagesPage from '@/features/admin/system/SystemMessagesPage'
import StorePage from '@/features/admin/store/StorePage'
import CreditConfigPage from '@/features/admin/credit-config/CreditConfigPage'
import ArticlesPage from '@/features/admin/content/ArticlesPage'
import ContactRequestsPage from '@/features/content/ContactRequestsPage'

// =======================
// AGENT FEATURES
// =======================
import AgentDashboardPage from '@/features/agent/dashboard/DashboardPage'
import OrdersPage from '@/features/orders/OrdersPage'
import InvoicesPage from '@/features/orders/InvoicesPage'
import PaymentsPage from '@/features/payments/PaymentsPage'
import DiagnosisQueuePage from '@/features/diagnosis/DiagnosisQueuePage'
import DiagnosisCasePage from '@/features/diagnosis/DiagnosisCasePage'
import DiseaseContentPage from '@/features/diagnosis/DiseaseContentPage'
import AdvisorySessionsPage from '@/features/diagnosis/AdvisorySessionsPage'
import NotFoundPage from '@/features/not-found/NotFoundPage'
import RouteErrorPage from '@/components/RouteErrorPage'
import AgentInventoryPage from '@/features/agent/inventory/StockOverviewPage'
import { StockHistoryRedirect } from '@/features/agent/inventory/StockHistoryPage'
import AgentStocktakePage from '@/features/agent/inventory/StocktakeListPage'
import StocktakeDetailPage from '@/features/agent/inventory/StocktakeDetailPage'
import AgentDeliveriesPage from '@/features/agent/deliveries/DeliveriesPage'
import AgentSuppliersPage from '@/features/agent/purchases/SuppliersPage'
import RefundsPage from '@/features/agent/refunds/RefundsPage'
import ReturnsListPage from '@/features/agent/returns/ReturnsListPage'
import ReturnCreatePage from '@/features/agent/returns/ReturnCreatePage'
import ReturnDetailPage from '@/features/agent/returns/ReturnDetailPage'
import AgentGoodsReceiptsPage from '@/features/agent/purchases/GoodsReceiptsPage'
import GoodsReceiptDetailPage from '@/features/agent/purchases/GoodsReceiptDetailPage'
import ReceiptImportPage from '@/features/agent/purchases/ReceiptImportPage'
import AgentStaffPage from '@/features/agent/staff/StaffPage'
import AgentActivityLogPage from '@/features/agent/system/ActivityLogPage'
import AgentSettingsPage from '@/features/agent/system/SettingsPage'

// =======================
// SALES FEATURES
// =======================
import SalesDashboardPage from '@/features/sales/dashboard/DashboardPage'
import SalesProductsPage from '@/features/sales/products/ProductsPage'
import CounterSalesPage from '@/features/sales/counter-sales/CounterSalesPage'
import CustomersPage from '@/features/customers/CustomersPage'
import DebtsPage from '@/features/debts/DebtsPage'
import CustomerDebtPage from '@/features/debts/CustomerDebtPage'
import CropSeasonsPage from '@/features/crop-seasons/CropSeasonsPage'
import SalesSettingsPage from '@/features/sales/settings/SettingsPage'

// =======================
// DELIVERY FEATURES
// =======================
import DeliveryDashboardPage from '@/features/delivery/dashboard/DashboardPage'
import DeliveriesPage from '@/features/delivery/deliveries/DeliveriesPage'
import DeliveryDetailPage from '@/features/delivery/deliveries/DeliveryDetailPage'
import ReturnPickupsPage from '@/features/delivery/pickups/ReturnPickupsPage'
import ReturnPickupDetailPage from '@/features/delivery/pickups/ReturnPickupDetailPage'

// Load chart libraries only when a detailed report is opened.
const AgentDeliveryReportsPage = lazy(() => import('@/features/agent/deliveries/DeliveryReportsPage'))
const DeliveryMapPage = lazy(() => import('@/features/agent/deliveries/DeliveryMapPage'))
const mapFallback = <p role="status" className="p-5 text-sm text-slate-500">Đang tải bản đồ...</p>
const InventoryPlanningPage = lazy(() => import('@/features/agent/inventory/InventoryPlanningPage'))
const DebtReportsPage = lazy(() => import('@/features/agent/debts/DebtReportsPage'))
const reportFallback = <p role="status" className="p-5 text-sm text-slate-500">Đang tải báo cáo...</p>

function InventoryPlanningRedirect({ section }: { section: 'suggestions' | 'seasonal-rules' | 'analysis' }) {
  const { search, hash } = useLocation()
  const params = new URLSearchParams(search)
  params.set('section', section === 'analysis' ? 'alerts' : section)
  return <Navigate replace to={{ pathname: section === 'analysis' ? '/agent/inventory' : inventoryPlanningPath, search: `?${params}`, hash }} />
}

function RootRedirect() {
  const { currentRole } = useAuth()
  if (currentRole === 'agent') return <Navigate to="/agent" replace />
  if (currentRole === 'sales_staff') return <Navigate to="/sales" replace />
  if (currentRole === 'delivery_staff') return <Navigate to="/delivery" replace />
  return <AdminDashboardPage />
}

function DebtPolicyRedirect() {
  const { currentRole } = useAuth()
  return <Navigate replace to={`${currentRole === 'sales_staff' ? '/sales' : '/agent'}/debts?tab=policy`} />
}

// Every top-level route shows RouteErrorPage instead of React Router's developer page; a chunk lost to a deploy reloads.
const routeError = <RouteErrorPage />

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage />, errorElement: routeError },
  { path: '/forgot-password', element: <ForgotPasswordPage />, errorElement: routeError },
  { path: '/reset-password', element: <ResetPasswordPage />, errorElement: routeError },
  {
    element: <ProtectedRoute />,
    errorElement: routeError,
    children: [
      {
        path: '/',
        element: <DashboardLayout />,
        children: [
          // Index route directs to correct dashboard based on role
          { index: true, element: <RootRedirect /> },
          { path: 'notifications', element: <NotificationsPage /> },

          // --- ADMIN ROUTES ---
          {
            path: 'admin/accounts',
            element: <RequireRole role="admin"><RequirePermission module="accounts"><AgentStaffPage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/roles',
            element: <RequireRole role="admin"><RequirePermission module="roles"><RolesPage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/products/categories',
            element: <RequireRole role="admin"><CategoriesPage /></RequireRole>,
          },
          {
            path: 'admin/products/brands',
            element: <RequireRole role="admin"><BrandsPage /></RequireRole>,
          },
          {
            path: 'admin/products/master',
            element: <RequireRole role="admin"><RequirePermission module="products"><ProductManagementPage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/products/ingredients',
            element: <RequireRole role="admin"><RequirePermission module="products"><ActiveIngredientsPage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/ai/models',
            element: <RequireRole role="admin"><RequirePermission module="ai-config"><AiModelsPage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/ai/policies',
            element: <RequireRole role="admin"><RequirePermission module="ai-config"><AiPolicyConfigsPage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/ai/provider',
            element: <RequireRole role="admin"><RequirePermission module="ai-provider"><AiProviderPage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/diseases',
            element: <RequireRole role="admin"><RequirePermission module="diseases"><DiseaseContentPage /></RequirePermission></RequireRole>,
          },
          { path: 'admin/articles', element: <RequireRole role="admin"><ArticlesPage /></RequireRole> },
          { path: 'agent/articles', element: <RequireRole role="agent"><ArticlesPage /></RequireRole> },
          { path: 'admin/contact-requests', element: <RequireRole role="admin"><ContactRequestsPage /></RequireRole> },
          { path: 'agent/contact-requests', element: <RequireRole role={["agent", "sales_staff"]}><ContactRequestsPage /></RequireRole> },
          { path: 'sales/contact-requests', element: <RequireRole role="sales_staff"><ContactRequestsPage /></RequireRole> },
          {
            path: 'admin/notifications',
            element: <RequireRole role="admin"><NotificationsPage /></RequireRole>,
          },
          {
            path: 'admin/store',
            element: <RequireRole role="admin"><RequirePermission module="store"><StorePage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/system-messages',
            element: <RequireRole role="admin"><RequirePermission module="system-messages"><SystemMessagesPage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/audit-logs',
            element: <RequireRole role="admin"><RequirePermission module="audit-logs"><AuditLogsPage /></RequirePermission></RequireRole>,
          },
          {
            path: 'admin/credit-config',
            element: <RequireRole role="admin"><RequirePermission module="accounts"><CreditConfigPage /></RequirePermission></RequireRole>,
          },

          // --- AGENT ROUTES ---
          {
            path: 'agent',
            element: <RequireRole role="agent"><AgentDashboardPage /></RequireRole>,
          },
          {
            path: 'agent/orders',
            element: <RequireRole role={["agent", "sales_staff"]}><OrdersPage /></RequireRole>,
          },
          { path: 'agent/exchanges', element: <RequireRole role={["admin", "agent", "sales_staff"]}><DetailListLayout><ExchangesPage /></DetailListLayout></RequireRole>, children: [
            { path: 'new', element: <ExchangeCreatePage /> },
            { path: ':id', element: <ExchangeDetailPage /> },
          ] },
          { path: 'sales/exchanges', element: <RequireRole role={"sales_staff"}><DetailListLayout><ExchangesPage /></DetailListLayout></RequireRole>, children: [
            { path: 'new', element: <ExchangeCreatePage /> },
            { path: ':id', element: <ExchangeDetailPage /> },
          ] },
          { path: 'agent/invoices', element: <RequireRole role={["admin", "agent", "sales_staff"]}><InvoicesPage /></RequireRole> },
          { path: 'sales/invoices', element: <RequireRole role="sales_staff"><InvoicesPage /></RequireRole> },
          {
            path: 'agent/counter-sales',
            element: <RequireRole role={["agent", "sales_staff"]}><CounterSalesPage /></RequireRole>,
          },
          {
            path: 'agent/payments',
            element: <RequireRole role={["agent", "sales_staff"]}><PaymentsPage /></RequireRole>,
          },
          {
            path: 'agent/ai-recommendations',
            element: <RequireRole role={["agent", "sales_staff"]}><DetailListLayout><DiagnosisQueuePage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><DiagnosisCasePage /></DetailRoute> }],
          },
          {
            path: 'agent/diseases',
            element: <RequireRole role="agent"><DiseaseContentPage /></RequireRole>,
          },
          {
            path: 'agent/advisory-sessions',
            element: <RequireRole role="agent"><AdvisorySessionsPage /></RequireRole>,
          },
          {
            path: 'agent/products/categories',
            element: <RequireRole role="agent"><CategoriesPage /></RequireRole>,
          },
          {
            path: 'agent/products/brands',
            element: <RequireRole role="agent"><BrandsPage /></RequireRole>,
          },
          {
            path: 'agent/products',
            element: <RequireRole role={["agent", "sales_staff"]}><ProductManagementPage /></RequireRole>,
          },
          {
            path: 'agent/inventory',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><AgentInventoryPage /></RequireRole>,
          },
          {
            path: inventoryPlanningPath,
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><Suspense fallback={reportFallback}><InventoryPlanningPage /></Suspense></RequireRole>,
          },
          {
            path: 'agent/inventory/replenishment',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><InventoryPlanningRedirect section="suggestions" /></RequireRole>,
          },
          {
            path: 'agent/inventory/seasonal-rules',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><InventoryPlanningRedirect section="seasonal-rules" /></RequireRole>,
          },
          {
            path: 'agent/inventory/reports/planning',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><InventoryPlanningRedirect section="analysis" /></RequireRole>,
          },
          {
            path: 'agent/inventory/stock-card',
            element: <StockHistoryRedirect card />,
          },
          {
            path: 'agent/inventory/history',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><StockHistoryRedirect /></RequireRole>,
          },
          {
            path: 'agent/farmers',
            element: <RequireRole role={["agent", "sales_staff"]}><CustomersPage /></RequireRole>,
          },
          {
            path: 'agent/debts',
            element: <RequireRole role={["agent", "sales_staff"]}><DetailListLayout><DebtsPage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><CustomerDebtPage /></DetailRoute> }],
          },
          {
            path: 'agent/debts/reports',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><Suspense fallback={reportFallback}><DebtReportsPage /></Suspense></RequireRole>,
          },
          {
            path: 'agent/inventory/movements',
            element: <StockHistoryRedirect />,
          },
          {
            path: 'agent/refunds',
            element: <RequireRole role={["agent", "sales_staff"]}><RefundsPage /></RequireRole>,
          },
          {
            path: 'agent/returns',
            element: <RequireRole role={["agent", "sales_staff"]}><DetailListLayout><ReturnsListPage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><ReturnDetailPage /></DetailRoute> }],
          },
          {
            path: 'agent/returns/new',
            element: <RequireRole role={["agent", "sales_staff"]}><ReturnCreatePage /></RequireRole>,
          },
          {
            path: 'agent/inventory/reports',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><AgentInventoryPage reportEntry /></RequireRole>,
          },
          {
            path: 'agent/inventory/stocktake',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><DetailListLayout><AgentStocktakePage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><StocktakeDetailPage /></DetailRoute> }],
          },
          {
            path: 'agent/deliveries',
            element: <RequireRole role={["agent", "sales_staff"]}><AgentDeliveriesPage /></RequireRole>,
          },
          {
            path: 'agent/deliveries/map',
            element: <RequireRole role={["agent", "sales_staff"]}><Suspense fallback={mapFallback}><DeliveryMapPage /></Suspense></RequireRole>,
          },
          {
            path: 'agent/deliveries/reports',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><Suspense fallback={reportFallback}><AgentDeliveryReportsPage /></Suspense></RequireRole>,
          },
          {
            path: 'agent/purchases/suppliers',
            element: <RequireRole role={["agent", "sales_staff"]}><AgentSuppliersPage /></RequireRole>,
          },
          {
            path: 'agent/purchases/orders',
            element: <Navigate to="/agent/purchases/receipts" replace />,
          },
          {
            path: 'agent/purchases/receipts',
            element: <RequireRole role={["admin", "agent", "sales_staff"]}><DetailListLayout><AgentGoodsReceiptsPage /></DetailListLayout></RequireRole>,
            children: [
              { path: 'import', element: <DetailRoute><ReceiptImportPage /></DetailRoute> },
              { path: ':id', element: <DetailRoute><GoodsReceiptDetailPage /></DetailRoute> },
            ],
          },
          {
            path: 'agent/price-lists',
            element: <RequireRole role={["agent", "sales_staff"]}><Navigate replace to="/agent/credit-config?tab=PRICES" /></RequireRole>,
          },
          {
            path: 'agent/crop-seasons',
            element: <RequireRole role={["agent", "sales_staff"]}><CropSeasonsPage /></RequireRole>,
          },
          {
            path: 'agent/debt-policy',
            element: <RequireRole role={["agent", "sales_staff"]}><DebtPolicyRedirect /></RequireRole>,
          },
          {
            path: 'agent/credit-config',
            element: <RequireRole role={["agent", "sales_staff"]}><CreditConfigPage /></RequireRole>,
          },
          {
            path: 'agent/staff',
            element: <RequireRole role="agent"><AgentStaffPage /></RequireRole>,
          },
          {
            path: 'agent/activity-log',
            element: <RequireRole role="agent"><AgentActivityLogPage /></RequireRole>,
          },
          {
            path: 'agent/settings',
            element: <RequireRole role="agent"><AgentSettingsPage /></RequireRole>,
          },

          // --- SALES ROUTES ---
          {
            path: 'sales',
            element: <RequireRole role="sales_staff"><SalesDashboardPage /></RequireRole>,
          },
          {
            path: 'sales/farmers',
            element: <RequireRole role="sales_staff"><CustomersPage /></RequireRole>,
          },
          {
            path: 'sales/products',
            element: <RequireRole role="sales_staff"><SalesProductsPage /></RequireRole>,
          },
          {
            path: 'sales/orders',
            element: <RequireRole role="sales_staff"><OrdersPage /></RequireRole>,
          },
          {
            path: 'sales/deliveries',
            element: <RequireRole role="sales_staff"><AgentDeliveriesPage /></RequireRole>,
          },
          {
            path: 'sales/deliveries/map',
            element: <RequireRole role="sales_staff"><Suspense fallback={mapFallback}><DeliveryMapPage /></Suspense></RequireRole>,
          },
          {
            path: 'sales/counter-sales',
            element: <RequireRole role="sales_staff"><CounterSalesPage /></RequireRole>,
          },
          {
            path: 'sales/payments',
            element: <RequireRole role="sales_staff"><PaymentsPage /></RequireRole>,
          },
          {
            path: 'sales/debts',
            element: <RequireRole role="sales_staff"><DetailListLayout><DebtsPage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><CustomerDebtPage /></DetailRoute> }],
          },
          {
            path: 'sales/inventory',
            element: <Navigate to="/agent/inventory" replace />,
          },
          {
            path: 'sales/returns',
            element: <RequireRole role="sales_staff"><DetailListLayout><ReturnsListPage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><ReturnDetailPage /></DetailRoute> }],
          },
          {
            path: 'sales/returns/new',
            element: <RequireRole role="sales_staff"><ReturnCreatePage /></RequireRole>,
          },
          {
            path: 'sales/inventory/stocktake',
            element: <RequireRole role="sales_staff"><DetailListLayout><AgentStocktakePage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><StocktakeDetailPage /></DetailRoute> }],
          },
          {
            path: 'sales/price-lists',
            element: <RequireRole role="sales_staff"><Navigate replace to="/agent/credit-config?tab=PRICES" /></RequireRole>,
          },
          {
            path: 'sales/advisory-sessions',
            element: <RequireRole role="sales_staff"><AdvisorySessionsPage /></RequireRole>,
          },
          {
            path: 'sales/ai-review',
            element: <RequireRole role="sales_staff"><DetailListLayout><DiagnosisQueuePage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><DiagnosisCasePage /></DetailRoute> }],
          },
          {
            path: 'sales/settings',
            element: <RequireRole role="sales_staff"><SalesSettingsPage /></RequireRole>,
          },

          // --- DELIVERY ROUTES ---
          {
            path: 'delivery/pickups',
            element: <RequireRole role="delivery_staff"><DetailListLayout><ReturnPickupsPage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><ReturnPickupDetailPage /></DetailRoute> }],
          },
          {
            path: 'delivery',
            element: <RequireRole role="delivery_staff"><DeliveryDashboardPage /></RequireRole>,
          },
          {
            path: 'delivery/deliveries',
            element: <RequireRole role="delivery_staff"><DetailListLayout><DeliveriesPage /></DetailListLayout></RequireRole>,
            children: [{ path: ':id', element: <DetailRoute><DeliveryDetailPage /></DetailRoute> }],
          },

          // Last: any address above does not match. Signed-out visitors never get here, ProtectedRoute sends them to /login.
          { path: '*', element: <NotFoundPage />, handle: { notFound: true } },
        ],
      },
    ],
  },
])
