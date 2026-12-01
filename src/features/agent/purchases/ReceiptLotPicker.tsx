import { useEffect, useState } from 'react'
import { inventoryApi } from '@/api/inventoryApi'
import type { InventoryLot } from '@/api/types'
import { describeError } from '@/api/client'
import Select from '@/components/ui/Select'
import { formatQty, todayInput } from '@/utils/units'

interface Props {
  storeProductId: string
  onPick: (lot: InventoryLot | null) => void
  disabled: boolean
}

const pageSize = 50

export default function ReceiptLotPicker({ storeProductId, onPick, disabled }: Props) {
  const [selected, setSelected] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [response, setResponse] = useState<{ key: string; lots: InventoryLot[]; total: number; error: string } | null>(null)
  const requestKey = JSON.stringify([storeProductId, search.trim(), page, retry])
  const current = response?.key === requestKey ? response : null
  const loading = current === null
  const lots = current?.lots ?? []
  const error = current?.error ?? ''
  const hasNext = page * pageSize < (current?.total ?? 0)

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      inventoryApi.getLots({ storeProductId, search: search.trim() || undefined, page, pageSize })
        .then(result => {
          if (cancelled) return
          setResponse({ key: requestKey, lots: result.items, total: result.totalCount, error: '' })
        })
        .catch(err => {
          if (!cancelled) setResponse({ key: requestKey, lots: [], total: 0, error: describeError(err, 'Không tải được danh sách lô.') })
        })
    }, 250)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [storeProductId, search, page, requestKey])

  const changePage = (next: number) => {
    setPage(next)
    setSelected('')
    onPick(null)
  }

  return <div className="space-y-2">
    {error ? <p role="alert" className="text-sm text-rose-700">{error} <button type="button" className="underline" disabled={disabled} onClick={() => setRetry(value => value + 1)}>Thử lại</button></p> : <>
      <label htmlFor="rl-existing-lot" className="block text-sm font-medium text-slate-700">Lô nhập bổ sung *</label>
      <Select id="rl-existing-lot" className="w-full h-10 px-3 rounded-lg border border-slate-200 text-sm" value={selected} disabled={disabled || loading} onChange={event => {
        const value = event.target.value
        setSelected(value)
        onPick(lots.find(l => l.id === value) ?? null)
      }}>
        <option value="">{loading ? 'Đang tải danh sách lô...' : 'Chọn số lô và hạn dùng...'}</option>
        {lots.filter(l => l.lotNumber).map(l => <option key={l.id} value={l.id} disabled={l.isExpired || (l.expiryDate !== null && l.expiryDate < todayInput()) || !['ACTIVE', 'DEPLETED'].includes(l.status)}>
          {l.lotNumber} · HSD {l.expiryDate ? l.expiryDate.split('-').reverse().join('/') : 'Không có'} · Tồn {formatQty(l.quantityOnHand)}{l.isExpired || (l.expiryDate !== null && l.expiryDate < todayInput()) ? ' · Đã hết hạn' : l.status === 'BLOCKED' ? ' · Bị khóa' : l.status === 'QUARANTINED' ? ' · Cách ly' : l.status === 'DEPLETED' ? ' · Đã hết hàng' : ''}
        </option>)}
      </Select>
      {!loading && !lots.some(l => l.lotNumber) && <p className="text-xs text-slate-500">Chưa tìm thấy lô. Chọn “Nhập lô mới” nếu nhận lô mới.</p>}
      {(page > 1 || hasNext) && <div className="flex items-center gap-3 text-sm">
        <button type="button" className="text-emerald-700 disabled:text-slate-400" disabled={disabled || loading || page === 1} onClick={() => changePage(page - 1)}>Trang trước</button>
        <span>Trang {page}</span>
        <button type="button" className="text-emerald-700 disabled:text-slate-400" disabled={disabled || loading || !hasNext} onClick={() => changePage(page + 1)}>Trang sau</button>
      </div>}
    </>}
    <details className="text-xs text-slate-500">
      <summary className="w-fit cursor-pointer rounded hover:text-slate-700 focus-visible:outline-emerald-500">{search.trim() ? `Đang lọc: ${search.trim()}` : 'Tìm theo số lô'}</summary>
      <label htmlFor="rl-lot-search" className="sr-only">Tìm số lô của sản phẩm</label>
      <input id="rl-lot-search" className="mt-2 w-full h-10 px-3 rounded-lg border border-slate-200 text-sm text-slate-900 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500" placeholder="Nhập số lô để tìm..." value={search} disabled={disabled} onChange={event => {
        setSearch(event.target.value)
        changePage(1)
      }} />
    </details>
  </div>
}
