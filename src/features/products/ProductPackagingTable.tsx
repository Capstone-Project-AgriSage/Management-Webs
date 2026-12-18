import { useState } from 'react'
import type { ProductResponse } from '@/api/productsApi'
import { usePermission } from '@/context/PermissionContext'
import { formatVnd } from '@/utils/money'
import { reloadProductPrices, type ProductPrices } from './productPrices'

/** Prices belong to a store's price list and a specific sale packaging. */
export default function ProductPackagingTable({ product, initialPrices }: { product: ProductResponse; initialPrices: ProductPrices }) {
  const { has } = usePermission()
  const canReadPrices = has('PRICING.READ')
  const [current, setPrices] = useState(initialPrices)
  const [retrying, setRetrying] = useState(false)
  const storeProductId = product.store?.storeProductId
  const error = current.error
  const retry = async () => {
    if (retrying || !canReadPrices || !storeProductId) return
    setRetrying(true)
    try { setPrices(await reloadProductPrices(product)) }
    finally { setRetrying(false) }
  }
  return <>
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[760px] text-left text-sm" aria-label="Quy cách và giá bán sản phẩm">
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>
            {['Đơn vị', 'Tên quy cách', 'Quy đổi', 'Vai trò', 'Giá bán', 'Mã vạch', 'Trạng thái'].map(label =>
              <th key={label} scope="col" className={`px-3 py-2 font-medium ${label === 'Quy đổi' || label === 'Giá bán' ? 'text-right' : ''}`}>{label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {product.packagings.map(p => {
            const price = current.values[p.id]
            const priceText = !p.isSaleUnit ? 'Không dùng để bán'
              : !canReadPrices ? 'Không có quyền xem giá'
              : !storeProductId ? 'Chưa thêm vào cửa hàng'
              : retrying ? 'Đang tải...'
              : error ? 'Không tải được giá'
              : !current.listName ? 'Chưa có bảng giá hiệu lực'
              : price == null ? 'Chưa có giá' : formatVnd(price)
            return <tr key={p.id}>
              <td className="px-3 py-2">{p.unitName}</td>
              <td className="px-3 py-2 text-slate-600">{p.packagingName ?? '--'}</td>
              <td className="px-3 py-2 text-right tabular-nums">{p.conversionToBase}</td>
              <td className="px-3 py-2 text-slate-600">{[p.isBaseUnit && 'Cơ sở', p.isPurchaseUnit && 'Mua', p.isSaleUnit && 'Bán'].filter(Boolean).join(', ') || '--'}</td>
              <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${p.isSaleUnit && price != null ? 'font-semibold text-emerald-700' : 'text-xs text-slate-500'}`}>{priceText}</td>
              <td className="px-3 py-2 font-mono text-xs text-slate-600">{p.barcode ?? '--'}</td>
              <td className="px-3 py-2 text-slate-600">{p.status === 'ACTIVE' ? 'Đang dùng' : 'Tạm ngưng'}</td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
    {current?.listName && <p className="text-[11px] text-slate-500">Giá bán theo từng quy cách · {current.listName} (bảng giá mặc định đang có hiệu lực).</p>}
    {canReadPrices && error && <p role="alert" className="text-xs text-rose-600">{error} <button type="button" disabled={retrying} className="font-semibold underline disabled:opacity-50" onClick={() => void retry()}>{retrying ? 'Đang tải...' : 'Thử lại'}</button></p>}
  </>
}
