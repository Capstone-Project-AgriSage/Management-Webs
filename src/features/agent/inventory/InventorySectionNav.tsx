import SectionTabs from '@/components/ui/SectionTabs'

type InventorySection = 'stock' | 'alerts' | 'history' | 'reports'

interface InventorySectionNavProps {
  active: InventorySection
  alertCount?: number | null
  canReadInventory: boolean
  canReadReports: boolean
}

export default function InventorySectionNav({ active, alertCount, canReadInventory, canReadReports }: InventorySectionNavProps) {
  const items = canReadInventory ? [
    { id: 'stock', label: 'Tồn kho', to: '/agent/inventory' },
    { id: 'history', label: 'Lịch sử kho', to: '/agent/inventory?section=history' },
  ] : []
  if (canReadInventory || canReadReports) items.splice(canReadInventory ? 1 : 0, 0, {
    id: 'alerts', label: `Cảnh Báo Tồn Kho${alertCount ? ` (${alertCount})` : ''}`, to: '/agent/inventory?section=alerts',
  })
  if (canReadReports) items.push({
    id: 'reports', label: 'Báo cáo kho',
    to: canReadInventory ? '/agent/inventory?section=reports' : '/agent/inventory/reports',
  })
  return <SectionTabs label="Quản lý tồn kho" active={active} items={items} />
}
