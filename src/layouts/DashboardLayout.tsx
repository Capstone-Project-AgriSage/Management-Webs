import { useCallback, useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { PermissionRoute } from '@/components/auth/PermissionRoute';
import Sidebar from '@/components/layout/Sidebar'
import Topbar from '@/components/layout/Topbar'
import { PageHeaderProvider } from '@/context/PageHeaderContext';
import { useAuth } from '@/context/AuthContext';
import StoreAlerts from '@/features/alerts/StoreAlerts';

export default function DashboardLayout() {
  const { user } = useAuth()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const closeSidebar = useCallback(() => setSidebarOpen(false), [])
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  useEffect(() => {
    const desktopQuery = window.matchMedia('(min-width: 1024px)')
    const closeOnDesktop = (e: MediaQueryList | MediaQueryListEvent) => {
      if (e.matches) setSidebarOpen(false)
    }
    closeOnDesktop(desktopQuery)
    desktopQuery.addEventListener('change', closeOnDesktop)
    return () => desktopQuery.removeEventListener('change', closeOnDesktop)
  }, [])

  return (
    <PageHeaderProvider>
      <div className={`agrisage-glass-app management-shell bg-background text-on-surface antialiased text-body-md min-h-screen flex selection:bg-primary-fixed selection:text-on-primary-fixed ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
        <Sidebar open={sidebarOpen} onClose={closeSidebar} collapsed={sidebarCollapsed} onToggle={() => setSidebarCollapsed(value => !value)} />
        <div className="management-workspace flex-1 flex flex-col min-w-0">
          <Topbar onMenuClick={() => setSidebarOpen(true)} menuOpen={sidebarOpen} />
          <main id="main-content" className="management-content flex-1 space-y-5" tabIndex={-1}>
            <PermissionRoute><Outlet /></PermissionRoute>
          </main>
        </div>
        {/* Keyed by user: a new sign-in starts with no cards and no remembered alerts of this tab. */}
        <StoreAlerts key={user?.id || 'anonymous'} />
      </div>
    </PageHeaderProvider>
  )
}
