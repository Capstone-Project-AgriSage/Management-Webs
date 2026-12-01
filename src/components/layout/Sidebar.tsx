import { canAccessRoute } from '@/components/auth/PermissionRoute';
import { usePermission } from '@/context/PermissionContext';
import { NavLink } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import type { NavItem } from '@/types';
import { useEffect, useRef } from 'react';

/* ── Admin-only imports (used for dynamic badges) ── */


function badgeClasses(tone: NavItem['badgeTone']) {
  switch (tone) {
    case 'error':
      return 'bg-error-container text-on-error-container font-bold'
    case 'primary':
      return 'bg-surface-container-high text-primary font-semibold'
    case 'warning':
      return 'bg-secondary-fixed text-on-secondary-fixed-variant font-semibold'
    default:
      return 'bg-surface-container text-on-surface-variant font-semibold'
  }
}

interface SidebarProps {
  open: boolean
  onClose: () => void
  collapsed: boolean
  onToggle: () => void
}

function useNavConfig() {
  const { user, currentRole } = useAuth()

  if (currentRole === 'admin') {
    const items: NavItem[] = [
      { label: 'Tổng quan hệ thống', to: '/', icon: 'monitoring', iconTone: 'primary' },
      { label: 'Cấu hình Tín dụng', to: '/admin/credit-config', icon: 'credit_score' },
      { label: 'Quản lý tài khoản', to: '/admin/accounts', icon: 'group' },
      { label: 'Hóa đơn bán hàng', to: '/agent/invoices', icon: 'receipt' },
      { label: 'Đổi hàng', to: '/agent/exchanges', icon: 'swap_horiz' },
      { label: 'Phân quyền', to: '/admin/roles', icon: 'admin_panel_settings' },
      { label: 'Danh mục sản phẩm', to: '/admin/products/categories', icon: 'category' },
      { label: 'Thương hiệu', to: '/admin/products/brands', icon: 'branding_watermark' },
      { label: 'Sản phẩm gốc', to: '/admin/products/master', icon: 'inventory_2' },
      { label: 'Tồn kho đại lý', to: '/agent/inventory', icon: 'warehouse' },
      { label: 'Kế hoạch nhập hàng', to: '/agent/inventory/replenishment', icon: 'shopping_cart' },
      { label: 'Quy tắc mùa vụ nhập hàng', to: '/agent/inventory/seasonal-rules', icon: 'event' },
      { label: 'Phân tích tồn kho', to: '/agent/inventory/reports/planning', icon: 'monitoring' },
      { label: 'Hoạt chất', to: '/admin/products/ingredients', icon: 'science' },
      { label: 'AI Models', to: '/admin/ai/models', icon: 'model_training' },
      { label: 'AI Policy', to: '/admin/ai/policies', icon: 'settings_suggest' },
      { label: 'Nhà cung cấp AI', to: '/admin/ai/provider', icon: 'key' },
      { label: 'Vấn đề & cách xử lý', to: '/admin/diseases', icon: 'healing' },
      { label: 'Thông báo', to: '/admin/notifications', icon: 'notifications' },
      { label: 'Bài viết & Tin tức', to: '/admin/articles', icon: 'article' },
      { label: 'Yêu cầu liên hệ', to: '/admin/contact-requests', icon: 'support_agent' },
      { label: 'Nhật ký', to: '/admin/audit-logs', icon: 'manage_search' },
      { label: 'Tin nhắn hệ thống', to: '/admin/system-messages', icon: 'sms' },
    ]
    return { groups: [{ title: '', items }], brandIcon: 'shield_person', brandLabel: 'ADMIN', hubLabel: undefined }
  }

  if (currentRole === 'agent') {

    const groups = [
      {
        title: 'Chung',
        items: [
          { label: 'Tổng quan', to: '/agent', icon: 'dashboard' },
          { label: 'Bán tại quầy', to: '/agent/counter-sales', icon: 'point_of_sale' },
          { label: 'Đơn hàng', to: '/agent/orders', icon: 'receipt_long' },
          { label: 'Hóa đơn bán hàng', to: '/agent/invoices', icon: 'receipt' },
          { label: 'Đổi hàng', to: '/agent/exchanges', icon: 'swap_horiz' },
          { label: 'Thanh toán', to: '/agent/payments', icon: 'payments' },
          { label: 'Trả hàng', to: '/agent/returns', icon: 'assignment_return' },
          { label: 'Hoàn tiền', to: '/agent/refunds', icon: 'currency_exchange' },
          // Read only since Human Review was removed (AI_DIAGNOSIS.md 2.0): the farmers' cases, to follow up.
          { label: 'Chẩn đoán AI', to: '/agent/ai-recommendations', icon: 'psychology', iconTone: 'primary' as const },
          { label: 'Ca tư vấn vật tư', to: '/agent/advisory-sessions', icon: 'forum' }
        ]
      },
      {
        title: 'Quản lý kho & Sản phẩm',
        items: [
          { label: 'Sản phẩm', to: '/agent/products', icon: 'category' },
          { label: 'Danh mục sản phẩm', to: '/agent/products/categories', icon: 'account_tree' },
          { label: 'Thương hiệu', to: '/agent/products/brands', icon: 'branding_watermark' },
          { label: 'Tồn kho', to: '/agent/inventory', icon: 'inventory_2' },
          { label: 'Kế hoạch nhập hàng', to: '/agent/inventory/replenishment', icon: 'shopping_cart' },
          { label: 'Quy tắc mùa vụ nhập hàng', to: '/agent/inventory/seasonal-rules', icon: 'event' },
          { label: 'Phân tích tồn kho', to: '/agent/inventory/reports/planning', icon: 'monitoring' },
          { label: 'Biến động kho', to: '/agent/inventory/movements', icon: 'sync_alt' },
          { label: 'Thẻ kho', to: '/agent/inventory/stock-card', icon: 'menu_book' },
          { label: 'Kiểm kê', to: '/agent/inventory/stocktake', icon: 'fact_check' },
          { label: 'Giao hàng', to: '/agent/deliveries', icon: 'local_shipping' },
          { label: 'Bản đồ giao hàng', to: '/agent/deliveries/map', icon: 'map' },
        ]
      },
      {
        title: 'Mua hàng & Công nợ',
        items: [
          { label: 'Nhà cung cấp', to: '/agent/purchases/suppliers', icon: 'storefront' },
          { label: 'Phiếu nhập hàng', to: '/agent/purchases/receipts', icon: 'shopping_cart' },
          { label: 'Công nợ', to: '/agent/debts', icon: 'pending_actions' },
          { label: 'Vụ mùa', to: '/agent/crop-seasons', icon: 'agriculture' },
          { label: 'Chính sách công nợ', to: '/agent/debt-policy', icon: 'rule' },
          { label: 'Nhóm khách & tín dụng', to: '/agent/credit-config', icon: 'credit_score' },
          { label: 'Bảng giá', to: '/agent/price-lists', icon: 'price_change' },
        ]
      },
      {
        title: 'Cộng đồng & Quản trị',
        items: [
          { label: 'Bài viết & Tin tức', to: '/agent/articles', icon: 'article' },
          { label: 'Yêu cầu liên hệ', to: '/agent/contact-requests', icon: 'support_agent' },
          { label: 'Khách hàng', to: '/agent/farmers', icon: 'groups' },
          { label: 'Vấn đề & cách xử lý', to: '/agent/diseases', icon: 'healing' },
          { label: 'Nhân sự', to: '/agent/staff', icon: 'manage_accounts' },
          { label: 'Nhật ký kiểm toán', to: '/agent/activity-log', icon: 'history_toggle_off' },
          { label: 'Cài đặt', to: '/agent/settings', icon: 'settings' },
        ]
      }
    ]
    return { groups, brandIcon: 'eco', brandLabel: 'OS', hubLabel: user.hub }
  }

  if (currentRole === 'sales_staff') {
    const items: NavItem[] = [
      { label: 'Tổng quan', to: '/sales', icon: 'dashboard' },
      { label: 'Bán tại quầy', to: '/sales/counter-sales', icon: 'point_of_sale' },
      { label: 'Khách hàng', to: '/sales/farmers', icon: 'groups' },
      { label: 'Sản phẩm', to: '/sales/products', icon: 'category' },
      { label: 'Đơn hàng', to: '/sales/orders', icon: 'receipt_long' },
      { label: 'Hóa đơn bán hàng', to: '/sales/invoices', icon: 'receipt' },
      { label: 'Giao hàng', to: '/sales/deliveries', icon: 'local_shipping' },
      { label: 'Bản đồ giao hàng', to: '/sales/deliveries/map', icon: 'map' },
      { label: 'Thanh toán', to: '/sales/payments', icon: 'payments' },
      { label: 'Trả hàng', to: '/sales/returns', icon: 'assignment_return' },
      { label: 'Đổi hàng', to: '/sales/exchanges', icon: 'swap_horiz' },
      { label: 'Công nợ', to: '/sales/debts', icon: 'pending_actions' },
      { label: 'Kho', to: '/sales/inventory', icon: 'inventory_2' },
      { label: 'Kế hoạch nhập hàng', to: '/agent/inventory/replenishment', icon: 'shopping_cart' },
      { label: 'Quy tắc mùa vụ nhập hàng', to: '/agent/inventory/seasonal-rules', icon: 'event' },
      { label: 'Phân tích tồn kho', to: '/agent/inventory/reports/planning', icon: 'monitoring' },
      { label: 'Kiểm kê', to: '/sales/inventory/stocktake', icon: 'fact_check' },
      { label: 'Bảng giá', to: '/sales/price-lists', icon: 'price_change' },
      // Shown by the DIAGNOSIS.READ permission (canAccessRoute below); no review right any more.
      { label: 'Ca chẩn đoán AI', to: '/sales/ai-review', icon: 'psychology', iconTone: 'primary' as const },
      { label: 'Ca tư vấn vật tư', to: '/sales/advisory-sessions', icon: 'forum' },
      { label: 'Cài đặt', to: '/sales/settings', icon: 'settings' },
      { label: 'Yêu cầu liên hệ', to: '/sales/contact-requests', icon: 'support_agent' },
    ]
    items.push(
      { label: 'Hoàn tiền', to: '/agent/refunds', icon: 'currency_exchange' },
      { label: 'Nhà cung cấp', to: '/agent/purchases/suppliers', icon: 'storefront' },
      { label: 'Phiếu nhập hàng', to: '/agent/purchases/receipts', icon: 'shopping_cart' },
      { label: 'Vụ mùa', to: '/agent/crop-seasons', icon: 'agriculture' },
      { label: 'Chính sách công nợ', to: '/agent/debt-policy', icon: 'rule' },
      { label: 'Nhóm khách & tín dụng', to: '/agent/credit-config', icon: 'credit_score' },
    )
    return { groups: [{ title: '', items }], brandIcon: 'eco', brandLabel: 'Sales', hubLabel: user.storeName }
  }

  // delivery_staff
  const items: NavItem[] = [
    { label: 'Tổng quan', to: '/delivery', icon: 'dashboard' },
    { label: 'Danh sách giao hàng', to: '/delivery/deliveries', icon: 'local_shipping' },
  ]
  return { groups: [{ title: '', items }], brandIcon: 'eco', brandLabel: 'Delivery', hubLabel: user.hubName }
}

export default function Sidebar({ open, onClose, collapsed, onToggle }: SidebarProps) {
  const { groups: allGroups, brandIcon, brandLabel, hubLabel } = useNavConfig()
  const { has } = usePermission()
  const groups = allGroups.map(group => ({ ...group, items: group.items.filter(item => canAccessRoute(item.to, has)) })).filter(group => group.items.length > 0)
  const sidebarRef = useRef<HTMLElement>(null)
  const brandCaption = ({ ADMIN: 'Quản trị', OS: 'Quản lý', Sales: 'Bán hàng', Delivery: 'Giao hàng' } as Record<string, string>)[brandLabel] || brandLabel

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const controls = () => Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>('a[href], button') || []).filter(element => element.getClientRects().length > 0)
    controls()[0]?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose() }
      if (event.key !== 'Tab') return
      const items = controls()
      const first = items[0]
      const last = items.at(-1)
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', onKeyDown)
      opener?.focus()
    }
  }, [open, onClose])

  return (
    <>
      {open ? (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      ) : null}
      <aside
        ref={sidebarRef}
        id="management-sidebar"
        aria-label="Điều hướng quản lý"
        role={open ? 'dialog' : undefined}
        aria-modal={open ? true : undefined}
        className={`management-sidebar sidebar-drawer fixed left-0 top-0 h-dvh flex flex-col z-50 bg-white border-r border-outline-variant select-none ${
          open ? 'is-open' : ''
        }`}
      >
      <div className="sidebar-brand shrink-0">
        <div>
          <div className="flex items-center gap-space-sm">
            <div className="sidebar-brand-icon w-10 h-10 rounded-xl bg-primary flex items-center justify-center text-on-primary shadow-sm flex-shrink-0">
              <span className="material-symbols-outlined text-[20px]">{brandIcon}</span>
            </div>
            <div className="sidebar-expanded flex-1 min-w-0">
              <span className="font-headline-sm text-headline-sm text-primary font-bold tracking-tight">
                AgriSage
              </span>
              <p className="text-xs text-on-surface-variant mt-0.5">{brandCaption}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="lg:hidden shrink-0 w-7 h-7 flex items-center justify-center rounded text-on-surface-variant hover:bg-surface-container-low"
              aria-label="Đóng menu"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
          {hubLabel ? (
            <div className="sidebar-expanded mt-4 p-2.5 bg-surface-container-low rounded-lg border border-outline-variant flex items-center gap-2 overflow-hidden">
              <span className="material-symbols-outlined text-primary text-[16px] flex-shrink-0">warehouse</span>
              <span className="font-label-md text-label-md text-on-surface truncate font-semibold">
                {hubLabel}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <nav aria-label="Menu chính" className="sidebar-nav flex-1 min-h-0 overflow-y-auto pb-4">
        {groups.map((group, groupIdx) => (
          <div key={groupIdx} className={groupIdx > 0 ? 'mt-4' : ''}>
            {group.title && (
              <div className="sidebar-group-title px-3 pt-3 pb-2 text-[10px] font-semibold uppercase tracking-wider text-outline">
                {group.title}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={['/', '/agent', '/sales', '/delivery', '/agent/inventory', '/agent/debts', '/agent/products'].includes(item.to)}
                  onClick={onClose}
                  title={collapsed ? item.label : undefined}
                  aria-label={item.label}
                  className={({ isActive }) =>
                    `sidebar-link flex items-center justify-between px-3 py-2.5 font-label-md text-label-md rounded-lg transition-colors ${
                      isActive
                        ? 'is-active bg-primary-container/60 text-on-primary-fixed-variant font-semibold'
                        : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface font-medium'
                    }`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <div className="flex items-center gap-space-sm flex-1 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`material-symbols-outlined text-[20px] flex-shrink-0 ${
                            isActive ? 'text-primary' : ''
                          }`}
                        >
                          {item.icon}
                        </span>
                        <span className="sidebar-expanded truncate">{item.label}</span>
                      </div>
                      {item.badge ? (
                        <span
                          className={`sidebar-menu-badge ml-2 px-1.5 py-0.5 rounded-md text-[11px] tabular-nums flex-shrink-0 ${badgeClasses(item.badgeTone)}`}
                        >
                          {item.badge}
                        </span>
                      ) : isActive ? (
                        <span className="sidebar-expanded w-1.5 h-1.5 rounded-full bg-primary"></span>
                      ) : null}
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="sidebar-footer hidden lg:block shrink-0 border-t border-outline-variant">
        <button type="button" onClick={onToggle} className="sidebar-collapse hidden lg:flex w-full items-center gap-2 rounded-lg px-3 py-2 text-on-surface-variant hover:bg-surface-container-low transition-colors" aria-label={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'} aria-expanded={!collapsed} aria-controls="management-sidebar" title={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}>
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{collapsed ? 'keyboard_double_arrow_right' : 'keyboard_double_arrow_left'}</span>
          <span className="sidebar-expanded text-xs font-medium">Thu gọn thanh điều hướng</span>
        </button>
      </div>
      </aside>
    </>
  )
}
