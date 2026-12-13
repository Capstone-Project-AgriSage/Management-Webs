import type { CatalogProductDetail, CatalogPackaging } from '@/api/types'
import { packagingLabel } from '@/utils/packaging'
import { formatQty } from '@/utils/units'
import { formatVnd } from '@/utils/money'
import type { CounterSaleProductResponse } from '@/api/counterSalesApi'

export default function PackagingStockOptions({ product, stock, onSelect }: {
  product: CatalogProductDetail; stock: CounterSaleProductResponse['stock']; onSelect: (pack: CatalogPackaging) => void
}) {
  const baseUnit = (product.packagings.find(p => p.isBaseUnit)?.unitName ?? 'đơn vị cơ sở').toLowerCase()
  return <div className="space-y-2">
    <p className="text-sm text-slate-600 mb-3">{product.name}</p>
    <p className="text-xs text-slate-500">Tồn có thể bán đã trừ hàng giữ chỗ, không gồm lô hết hạn hoặc bị khóa. Chưa trừ đơn đang soạn.</p>
    {product.packagings.map(pack => {
      const label = packagingLabel(pack)
      const availability = stock.find(item => item.productPackagingId === pack.id)
      return <button key={pack.id} type="button" disabled={pack.price === null} onClick={() => onSelect(pack)}
        className="w-full flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 text-left hover:border-emerald-500 hover:bg-emerald-50/50 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:border-slate-200 transition-colors">
        <span className="min-w-0">
          <span className="block font-semibold text-slate-900">{label}</span>
          <span className="block text-xs text-slate-500">{pack.isBaseUnit ? 'Đơn vị cơ sở' : `1 ${label.toLowerCase()} = ${pack.conversionToBase} ${baseUnit}`}</span>
          <span className={`mt-1 block text-sm font-medium ${availability && availability.availableQuantity > 0 ? 'text-emerald-700' : availability ? 'text-amber-700' : 'text-slate-500'}`}>
            {!availability ? 'Chưa xác định tồn kho'
              : availability.availableQuantity > 0 ? `Có thể bán: ${formatQty(availability.availableQuantity)} ${label.toLowerCase()}`
              : availability.hasUnconfirmedLots ? 'Chưa có tồn đã xác nhận quy cách' : 'Hết hàng theo quy cách này'}
          </span>
          {availability?.hasUnconfirmedLots && <span className="block text-xs text-amber-700">Có lô cần xác nhận quy cách trong kho.</span>}
        </span>
        <span className="shrink-0 font-bold tabular-nums text-emerald-700">{pack.price !== null ? formatVnd(pack.price) : <span className="text-xs font-medium text-slate-500">Chưa có giá</span>}</span>
      </button>
    })}
  </div>
}
