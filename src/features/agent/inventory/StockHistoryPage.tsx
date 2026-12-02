import { Navigate, useSearchParams } from 'react-router-dom'
import SectionTabs from '@/components/ui/SectionTabs'
import StockCardPage from './StockCardPage'
import StockMovementsPage from './StockMovementsPage'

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
  const active = card ? 'card' : 'movements'
  const items = [{ id: 'movements', label: 'Biến động kho' }, { id: 'card', label: 'Thẻ kho' }].map(item => {
    const next = new URLSearchParams(params)
    if (item.id !== active) {
      next.delete('movementId')
      if (item.id === 'card') next.set('tab', 'card')
      else next.delete('tab')
    }
    return { ...item, to: { pathname: INVENTORY_PATH, search: next.toString() } }
  })
  const navigation = <SectionTabs label="Lịch sử kho" active={active} items={items} />
  return card ? <StockCardPage navigation={navigation} /> : <StockMovementsPage navigation={navigation} />
}
