export const inventoryPlanningPath = '/agent/inventory/planning'

export const inventoryPlanningSections = [
  { id: 'suggestions', label: 'Đề xuất nhập hàng', permission: 'REPLENISHMENT.READ' },
  { id: 'seasonal-rules', label: 'Quy tắc mùa vụ', permission: 'SEASONAL_RULES.READ' },
  { id: 'analysis', label: 'Phân tích tồn kho', permission: 'REPORTS.READ' },
] as const
