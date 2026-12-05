export const inventoryPlanningPath = '/agent/inventory/planning'
export const inventoryAlertsPath = '/agent/inventory?section=alerts'

export const inventoryPlanningSections = [
  { id: 'suggestions', label: 'Đề xuất nhập hàng', permission: 'REPLENISHMENT.READ' },
  { id: 'purchase-plans', label: 'Kế hoạch đã chốt', permission: 'REPLENISHMENT.READ' },
  { id: 'seasonal-rules', label: 'Quy tắc mùa vụ', permission: 'SEASONAL_RULES.READ' },
] as const
