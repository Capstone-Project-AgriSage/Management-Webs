export const debtTabs = [
  { id: 'overview', label: 'Tổng quan', permissions: ['DEBT.READ'] },
  { id: 'accounts', label: 'Theo khách hàng', permissions: ['DEBT.READ'] },
  { id: 'entries', label: 'Khoản nợ', permissions: ['DEBT.READ'] },
  { id: 'review', label: 'Cần xử lý', permissions: ['DEBT.READ'] },
  { id: 'schedule', label: 'Lịch thu nợ', permissions: ['DEBT.READ'] },
  { id: 'transfers', label: 'Chuyển khoản chờ duyệt', permissions: ['PAYMENTS.READ'] },
  { id: 'history', label: 'Lịch sử thu nợ', permissions: ['PAYMENTS.READ'] },
  { id: 'reports', label: 'Báo cáo', permissions: ['REPORTS.READ'] },
  { id: 'policy', label: 'Chính sách công nợ', permissions: ['DEBT_POLICY.READ'] },
] as const

export type DebtTab = typeof debtTabs[number]['id']

export const canViewDebtTab = (tab: typeof debtTabs[number], has: (code: string) => boolean) => tab.permissions.some(has)

// Keep the existing URL values for bookmarks, dashboard shortcuts and detail dialogs.
export const debtSections = [
  { id: 'overview', label: 'Tổng quan', views: ['overview'] },
  { id: 'accounts', label: 'Sổ nợ', views: ['accounts', 'entries'] },
  { id: 'review', label: 'Theo dõi nợ', views: ['review', 'schedule'] },
  { id: 'transfers', label: 'Thu nợ', views: ['transfers', 'history'] },
  { id: 'reports', label: 'Báo cáo', views: ['reports'] },
] as const satisfies readonly { id: DebtTab; label: string; views: readonly DebtTab[] }[]
