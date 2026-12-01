import OrderDashboard from '@/features/agent/dashboard/OrderDashboard'
import { usePageHeader } from '@/context/PageHeaderContext'

export default function DashboardPage() {
  usePageHeader({ title: 'Tổng quan cửa hàng', subtitle: 'Theo dõi kinh doanh, dòng tiền và việc cần xử lý' })
  return <div className="max-w-[1440px] min-w-0 mx-auto">
    <OrderDashboard reports ordersPath="/agent/orders" area="agent" />
  </div>
}
