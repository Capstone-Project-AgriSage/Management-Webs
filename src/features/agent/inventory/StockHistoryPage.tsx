import { Navigate, useSearchParams } from 'react-router-dom'
import SectionTabs from '@/components/ui/SectionTabs'
import StockCardPage from './StockCardPage'
import StockMovementsPage from './StockMovementsPage'
import StockAdjustmentRequests from './StockAdjustmentRequests'

const INVENTORY_PATH = '/agent/inventory'

export function StockHistoryRedirect({ card = false }: { card?: boolean }) {
  const [params] = useSearchParams()
  const next = new URLSearchParams(params)
  next.set('section', 'history')
  if (card) next.set('tab', 'card')
  return <Navigate to={{ pathname: INVENTORY_PATH, search: next.toString() }} replace />
}

export default function StockHistoryPage() {
  const [params] = useSearchParams()
  const card = params.get('tab') === 'card'
  const adjustments = params.get('tab') === 'adjustments'
  const active = adjustments ? 'adjustments' : card ? 'card' : 'movements'
  const items = [{ id: 'movements', label: 'Biến động kho' }, { id: 'card', label: 'Thẻ kho' }, { id: 'adjustments', label: 'Yêu cầu điều chỉnh' }].map(item => {
    const next = new URLSearchParams(params)
    if (item.id !== active) {
      next.delete('movementId')
      if (item.id !== 'movements') next.set('tab', item.id)
      else next.delete('tab')
    }
    return { ...item, to: { pathname: INVENTORY_PATH, search: next.toString() } }
  })
  const navigation = <SectionTabs label="Lịch sử kho" active={active} items={items} />
  return adjustments ? <div className="space-y-4">{navigation}<StockAdjustmentRequests /></div> : card ? <StockCardPage navigation={navigation} /> : <StockMovementsPage navigation={navigation} />
}
