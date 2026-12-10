import { useState } from 'react'
import { Minus, Pencil, Plus, Trash2 } from 'lucide-react'
import { formatVnd } from '@/utils/money'
import ProductThumb from '@/components/ui/ProductThumb'
import type { CounterSalePreviewResponse } from '@/api/types'
import { discountedUnitPrice, type CartItem } from './orderDraft'
import OpeningPackagesSuggestion from './OpeningPackagesSuggestion'

type PreviewLine = CounterSalePreviewResponse['items'][number]

interface CartLinesProps {
  items: CartItem[]
  /** Server prices for the current customer (null while loading or when the preview failed). */
  preview: CounterSalePreviewResponse | null
  /** Row index → server message (422 errors["items[i]"]). */
  errors: Record<number, string>
  onQuantity: (index: number, quantity: number) => void
  onDiscount: (index: number, discount: CartItem['discount']) => void
  onEditDiscount: (index: number) => void
  onRemove: (index: number) => void
  onStockChanged: () => void
}

/** Listed prices remain read-only; discount editing happens in the POS side panel. */
export default function CartLines({ items, preview, errors, onQuantity, onDiscount, onEditDiscount, onRemove, onStockChanged }: CartLinesProps) {

  return (
    <ul className="space-y-3">
      {items.map((item, idx) => {
        const line: PreviewLine | undefined = preview?.items.find((l) => l.storeProductId === item.product.id && l.productPackagingId === item.packagingId)
        const suggested = line?.suggestedUnitPrice ?? item.price
        const unitPrice = item.discount ? discountedUnitPrice(suggested, item.discount) : line?.unitPrice ?? item.price
        const shortage = line?.shortageBaseQuantity ?? 0
        return (
          <li key={`${item.product.id}-${item.packagingId}`} className={`p-3 rounded-xl border bg-surface ${errors[idx] ? 'border-rose-400' : 'border-outline-variant/60'}`}>
            <div className="flex justify-between items-start gap-2">
              <div className="flex items-start gap-2.5 min-w-0">
                <ProductThumb src={item.product.imageUrl} alt={item.product.name} className="w-10 h-10 rounded-lg border border-outline-variant/40" iconSize={18} />
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-on-surface leading-snug line-clamp-2">{item.product.name}</div>
                  <div className="text-xs text-on-surface-variant mt-0.5">{item.packagingName}</div>
                </div>
              </div>
              <button type="button" aria-label={`Xoá ${item.product.name}`} onClick={() => onRemove(idx)} className="p-1.5 rounded-lg text-on-surface-variant hover:text-rose-600 hover:bg-rose-50 shrink-0">
                <Trash2 size={15} />
              </button>
            </div>

            <div className="flex justify-between items-end gap-2 mt-2">
              <div>
                {item.discount ? (
                  <>
                    <div className="text-xs text-on-surface-variant line-through tabular-nums">{formatVnd(suggested)}</div>
                    <div className="text-emerald-700 font-bold tabular-nums">
                      {formatVnd(unitPrice)} <span className="ml-1 text-xs font-semibold text-error">-{item.discount.type === 'PERCENT' ? `${item.discount.value}%` : formatVnd(item.discount.value)}</span>
                    </div>
                    <p className="mt-1 text-xs text-on-surface-variant">{item.discount.reason}</p>
                  </>
                ) : (
                  <div className="text-emerald-700 font-bold tabular-nums">{formatVnd(unitPrice)}</div>
                )}
                <div className="flex gap-2 mt-1">
                  <button type="button" onClick={() => onEditDiscount(idx)} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">
                    <Pencil size={12} /> {item.discount ? 'Chỉnh sửa giảm giá' : 'Giảm giá'}
                  </button>
                  {item.discount && (
                    <button type="button" onClick={() => onDiscount(idx, undefined)} className="inline-flex items-center gap-1 text-xs font-medium text-on-surface-variant hover:underline">
                      Xóa giảm giá
                    </button>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1 rounded-lg p-1 border border-outline-variant/60 bg-surface-container-lowest">
                <button type="button" aria-label="Giảm số lượng" onClick={() => onQuantity(idx, Math.max(1, item.quantity - 1))} className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-surface-container">
                  <Minus size={14} />
                </button>
                <QuantityInput label={`Số lượng ${item.product.name}`} value={item.quantity} onChange={(q) => onQuantity(idx, q)} />
                <button type="button" aria-label="Tăng số lượng" onClick={() => onQuantity(idx, Math.min(100_000_000, item.quantity + 1))} className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-surface-container">
                  <Plus size={14} />
                </button>
              </div>
            </div>

            {line && <div className="mt-1 text-right text-xs text-on-surface-variant tabular-nums">Thành tiền {formatVnd(item.discount ? unitPrice * item.quantity : line.lineTotalAmount)}</div>}
            {shortage > 0 && (
              <p className="mt-1.5 text-xs font-medium text-amber-700">
                Cần chuẩn bị thêm {shortage} đơn vị cơ sở tại lô ưu tiên
                {item.conversionToBase > 1 ? ` (≈ ${Math.ceil(shortage / item.conversionToBase)} ${item.packagingName.toLowerCase()})` : ''} — kiểm tra tồn và đề xuất mở quy cách trước khi bán.
              </p>
            )}
            {errors[idx] && <p className="mt-1.5 text-xs font-medium text-rose-600">{errors[idx]}</p>}
            {shortage > 0 && item.conversionToBase === 1 && <OpeningPackagesSuggestion item={item} items={items} onOpened={onStockChanged} />}

          </li>
        )
      })}
    </ul>
  )
}

/**
 * Pack count typed by hand: keeps the text while the field is being edited (so clearing it to type "15" works)
 * and commits a number between 1 and 100,000,000 (FE_GUIDE_FLOW_1 §M3).
 */
function QuantityInput({ label, value, onChange }: { label: string; value: number; onChange: (q: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      className="w-12 h-7 text-center font-bold text-sm bg-transparent border-0 focus:ring-1 focus:ring-emerald-500 rounded-md tabular-nums"
      value={draft ?? String(value)}
      onChange={(e) => {
        const text = e.target.value.replace(/[^\d]/g, '')
        setDraft(text)
        if (Number(text) >= 1) onChange(Math.min(100_000_000, Number(text)))
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  )
}
