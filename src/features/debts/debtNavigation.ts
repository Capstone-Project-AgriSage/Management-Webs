export const debtTabs = [
  { id: 'overview', label: 'Tổng quan', permissions: ['DEBT.READ'] },
  { id: 'accounts', label: 'Theo khách hàng', permissions: ['DEBT.READ'] },
  { id: 'entries', label: 'Khoản nợ', permissions: ['DEBT.READ'] },
  { id: 'transfers', label: 'Chuyển khoản chờ duyệt', permissions: ['PAYMENTS.READ'] },
  { id: 'history', label: 'Lịch sử thu nợ', permissions: ['PAYMENTS.READ'] },
  { id: 'policy', label: 'Chính sách công nợ', permissions: ['DEBT_POLICY.READ'] },
] as const

export type DebtTab = typeof debtTabs[number]['id']

export const canViewDebtTab = (tab: typeof debtTabs[number], has: (code: string) => boolean) => tab.permissions.some(has)
