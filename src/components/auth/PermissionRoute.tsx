import { useEffect, type ReactNode } from 'react'
import { useLocation, useMatches } from 'react-router-dom'
import { usePermission } from '@/context/PermissionContext'
import { inventoryPlanningPath, inventoryPlanningSections } from '@/features/agent/inventory/inventoryPlanningNavigation'
import { canViewDebtTab, debtTabs } from '@/features/debts/debtNavigation'
const routes: [RegExp, string[]][] = [
  [/^\/$|^\/(agent|sales|delivery)$|^\/notifications$|\/settings$/, []],
  // AI diagnosis queue and case pages (the API additionally needs the member's review right to decide a case).
  [/\/(ai-review|ai-recommendations)(?:\/|$)/, ['DIAGNOSIS.READ']],
  // Disease content and treatments (reading; editing is checked per button, and by the API).
  [/\/diseases(?:\/|$)/, ['DISEASES.READ']],
  // What the Farmers were advised (input consultation log).
  [/\/advisory-sessions(?:\/|$)/, ['ADVISORY_SESSIONS.READ']],
  [/^\/admin\/roles/, ['PERMISSIONS.MANAGE_ROLES']],
  [/^\/admin\/accounts/, ['STAFF.READ']],
  [/^\/(admin|agent)\/products\/categories(?:\/|$)/, ['CATEGORIES.READ']],
  [/^\/(admin|agent)\/products\/brands(?:\/|$)/, ['BRANDS.READ']],
  [/^\/admin\/products\/ingredients/, ['INGREDIENTS.READ']],
  [/^\/admin\/products\/master/, ['PRODUCTS.READ']],
  [/^\/admin\/audit-logs|\/activity-log$/, ['AUDIT.READ']],
  // Simulated SMS with their codes ("Tin nhắn hệ thống"): Admin only, not delegable.
  [/^\/admin\/system-messages/, ['SYSTEM_MESSAGES.READ']],
  // The store's details: Admin page; the Store Owner and Sales Staff see the same panel inside "Cài đặt".
  [/^\/admin\/store(?:\/|$)/, ['STORE.READ']],
  [/^\/admin\/credit-config/, ['CUSTOMER_GROUPS.READ', 'CREDIT_TIERS.READ', 'PRICING.READ']],
  [/\/(admin|agent)\/articles(?:\/|$)/, ['ARTICLES.READ']],
  [/\/contact-requests(?:\/|$)/, ['CONTACT_REQUESTS.READ']],
  // The Claude provider and its API key (AI_DIAGNOSIS.md 2.2): admin-only permissions, not delegable.
  [/^\/admin\/ai\/provider(?:\/|$)/, ['AI_PROVIDER.READ']],
  [/^\/admin\/ai/, ['PERMISSIONS.MANAGE_ROLES']],
  [/\/reports(?:\/|$)/, ['REPORTS.READ']],
  [/\/(agent|sales)\/staff/, ['STAFF.READ_GET']],
  [/\/counter-sales/, ['COUNTER_SALES.SELL']],
  [/\/exchanges\/new$/, ['EXCHANGES.CREATE']],
  [/\/exchanges/, ['EXCHANGES.READ']],
  [/\/returns\/new$/, ['RETURNS.CREATE']],
  [/\/returns/, ['RETURNS.READ']],
  [/\/refunds/, ['REFUNDS.READ']],
  [/\/orders/, ['ORDERS.READ']],
  [/\/invoices/, ['INVOICES.READ']],
  [/\/payments/, ['PAYMENTS.READ']],
  [/\/products\/reviews/, ['STORE_PRODUCTS.READ']],
  [/\/products/, ['STORE_PRODUCTS.READ']],
  [/\/inventory\/stocktake/, ['STOCKTAKES.READ']],
  [/\/inventory\/replenishment/, ['REPLENISHMENT.READ']],
  [/\/inventory\/seasonal-rules/, ['SEASONAL_RULES.READ']],
  [/\/inventory/, ['INVENTORY.READ']],
  [/^\/delivery\/pickups(?:\/|$)/, ['RETURN_PICKUPS.READ']],
  [/\/deliveries/, ['DELIVERIES.READ']],
  [/\/purchases\/suppliers/, ['SUPPLIERS.READ']],
  [/\/purchases\/receipts/, ['GOODS_RECEIPTS.READ']],
  [/\/debts/, ['DEBT.READ']],
  [/\/farmers/, ['CUSTOMERS.READ']],
  [/\/price-lists/, ['PRICING.READ']],
  // Proposed permission of the crop season API (debt by season); the backend does not grant it yet.
  [/\/crop-seasons/, ['CROP_SEASONS.READ']],
  [/\/debt-policy/, ['DEBT_POLICY.READ']],
  [/\/credit-config/, ['CUSTOMER_GROUPS.READ', 'CREDIT_TIERS.READ', 'PRICING.READ']],
  [/^\/admin\/notifications/, []],
]
export function routePermissions(path: string): string[] | null { return routes.find(([pattern]) => pattern.test(path))?.[1] ?? null }
export function canAccessRoute(path: string, has: (code: string) => boolean): boolean {
  const [pathname, search = ''] = path.split('?')
  if (/^\/(agent|sales)\/debts\/?$/.test(pathname)) return debtTabs.some(tab => canViewDebtTab(tab, has))
  const section = new URLSearchParams(search).get('section')
  if (pathname.replace(/\/$/, '') === '/agent/inventory' && section === 'alerts') {
    return has('INVENTORY.READ') || has('REPORTS.READ')
  }
  if (pathname.replace(/\/$/, '') === inventoryPlanningPath) {
    if (section === 'analysis' || section === 'health') return has('REPORTS.READ') || has('INVENTORY.READ')
    return inventoryPlanningSections.some(({ permission }) => has(permission))
  }
  const codes = routePermissions(pathname)
  if (codes === null) return false
  // Each customer policy tab has its own read permission.
  return /\/credit-config\/?$/.test(pathname) ? codes.some(has) : codes.every(has)
}
export function PermissionRoute({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation()
  const { has, loading, error, refresh } = usePermission()
  // The catch-all "not found" route (handle.notFound) asks for no permission. Every real route stays closed unless the table above lists it.
  const notFound = useMatches().some(match => (match.handle as { notFound?: boolean } | undefined)?.notFound === true)
  useEffect(() => { void refresh() }, [pathname, refresh])
  if (notFound) return <>{children}</>
  if (loading) return <p role="status">Đang tải quyền truy cập…</p>
  if (error) return <div role="alert">{error} <button onClick={() => void refresh()}>Thử lại</button></div>
  if (!canAccessRoute(pathname + search, has)) return <div className="rounded-xl bg-white p-10 text-center" role="alert">Không có quyền truy cập chức năng này. Liên hệ Owner hoặc Admin để được cấp quyền.</div>
  return <>{children}</>
}
