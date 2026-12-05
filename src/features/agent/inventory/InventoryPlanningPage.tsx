import { lazy, Suspense } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import SectionTabs from '@/components/ui/SectionTabs'
import { usePageHeader } from '@/context/PageHeaderContext'
import { usePermission } from '@/context/PermissionContext'
import { inventoryAlertsPath, inventoryPlanningPath, inventoryPlanningSections } from './inventoryPlanningNavigation'

const pages = {
  suggestions: lazy(() => import('./ReplenishmentPage')),
  'purchase-plans': lazy(() => import('./PurchasePlansPage')),
  'seasonal-rules': lazy(() => import('./SeasonalRulesPage')),
}

export default function InventoryPlanningPage() {
  usePageHeader({
    title: 'Kế hoạch nhập hàng',
    subtitle: 'Phân tích nhu cầu và lập kế hoạch nhập hàng phù hợp với mùa vụ',
  })
  const { has } = usePermission()
  const [params] = useSearchParams()
  const availableSections = inventoryPlanningSections.filter(({ permission }) => has(permission))
  const requestedSection = inventoryPlanningSections.find(({ id }) => id === params.get('section'))
  const section = requestedSection ?? availableSections[0]
  const Content = section && has(section.permission) ? pages[section.id] : null
  if (params.get('section') === 'analysis' || params.get('section') === 'health') return <Navigate replace to={inventoryAlertsPath} />

  return (
    <div className="max-w-[1600px] mx-auto flex min-w-0 flex-col gap-space-md p-space-md">
      <SectionTabs
        label="Kế hoạch nhập hàng"
        active={section?.id}
        items={availableSections.map(({ id, label }) => ({ id, label, to: `${inventoryPlanningPath}?section=${id}` }))}
      />
      {Content ? (
        <Suspense fallback={<p role="status">Đang tải kế hoạch nhập hàng…</p>}>
          <Content />
        </Suspense>
      ) : <p role="alert">Bạn chưa có quyền xem mục này.</p>}
    </div>
  )
}
