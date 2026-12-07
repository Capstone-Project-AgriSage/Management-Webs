import type { ReactNode } from 'react'
import { formatDate, formatQty } from '@/utils/units'
import './receiptQuality.css'

export interface ReceiptQualityLine {
  id: string
  productId: string
  productName: string
  sku: string
  packaging: string
  received: number
  rejected: number
  returnedRejected?: number
  replacementRequested?: number
  lot: string | null
  expiry: string | null
  manufacture?: string | null
  qualityNote?: string | null
  amount: number
}

const money = (value: number) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(value) + ' đ'

export default function ReceiptQualityView({ lines, posted = false, actions, headerAction }: {
  lines: ReceiptQualityLine[]
  posted?: boolean
  actions?: (line: ReceiptQualityLine) => ReactNode
  headerAction?: ReactNode
}) {
  const groups = new Map<string, ReceiptQualityLine[]>()
  const rowActions = new Map(lines.map(line => [line.id, actions?.(line)]))
  const hasActions = [...rowActions.values()].some(Boolean)
  for (const line of lines) {
    const key = line.productId + '|' + line.packaging
    groups.set(key, [...(groups.get(key) ?? []), line])
  }
  const quantities = (select: (line: ReceiptQualityLine) => number) => {
    const units = new Map<string, number>()
    for (const line of lines) units.set(line.packaging, (units.get(line.packaging) ?? 0) + select(line))
    return [...units].filter(([, quantity]) => quantity !== 0).map(([unit, quantity]) => `${formatQty(quantity)} ${unit}`).join(' + ') || '0'
  }
  const lotCount = new Set(lines.map(line => `${line.productId}|${line.lot?.trim().toLowerCase() ?? ''}|${line.expiry ?? ''}`)).size
  const sameUnit = new Set(lines.map(line => line.packaging)).size === 1
  const received = lines.reduce((sum, line) => sum + line.received, 0)
  const rejected = lines.reduce((sum, line) => sum + line.rejected, 0)
  const acceptedPercent = received > 0 ? (received - rejected) / received * 100 : 0
  return <div className="space-y-4" aria-label="Kiểm nhận chất lượng theo lô">
    <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5" aria-labelledby="quality-overview">
      <h2 id="quality-overview" className="font-semibold">Tổng quan nhận hàng</h2>
      <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div><dt className="text-sm text-on-surface-variant">Số lượng thực nhận</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{quantities(line => line.received)}</dd></div>
        <div><dt className="text-sm text-on-surface-variant">Đạt chất lượng</dt><dd className="mt-1 text-lg font-semibold tabular-nums text-emerald-600">{quantities(line => line.received - line.rejected)}</dd></div>
        <div><dt className="text-sm text-on-surface-variant">Lỗi / hư hỏng</dt><dd className="mt-1 text-lg font-semibold tabular-nums text-rose-600">{quantities(line => line.rejected)}</dd></div>
        <div><dt className="text-sm text-on-surface-variant">Số lô hàng</dt><dd className="mt-1 text-lg font-semibold tabular-nums">{lotCount}</dd></div>
      </dl>
      {sameUnit && received > 0 && <div className="mt-5">
        <p className="mb-2 text-sm font-medium">Phân bố chất lượng</p>
        <div role="img" aria-label={`${formatQty(acceptedPercent)}% đạt, ${formatQty(100 - acceptedPercent)}% lỗi`} className="flex h-2.5 overflow-hidden rounded-full bg-surface-container-low">
          <div className="bg-emerald-500" style={{ width: `${acceptedPercent}%` }} /><div className="bg-rose-500" style={{ width: `${100 - acceptedPercent}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-xs"><span className="text-emerald-600">{formatQty(acceptedPercent)}% đạt</span><span className="text-rose-600">{formatQty(100 - acceptedPercent)}% lỗi</span></div>
      </div>}
    </section>
    <section className="space-y-3" aria-labelledby="quality-products">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="quality-products" className="font-semibold">Các dòng hàng ({new Set(lines.map(line => line.productId)).size} sản phẩm)</h2>{headerAction}</div>
      {[...groups].map(([key, entries]) => <article key={key} className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
        <div className="px-4 py-2">
        <h3 className="font-semibold">{entries[0].productName}</h3>
        <p className="mt-1 text-xs text-on-surface-variant">{entries[0].sku} · Quy cách: {entries[0].packaging}</p>
        </div>
        <div className="overflow-x-auto"><table className="receipt-quality-table w-full min-w-[620px] text-left text-sm" aria-label={`Chi tiết lô ${entries[0].productName}`}>
          <thead className="border-y border-outline-variant bg-surface-container-low text-xs text-on-surface-variant"><tr>
            <th className="px-4 py-2 font-medium">Số lô</th><th className="px-3 py-2 font-medium">HSD</th>
            <th className="px-3 py-2 text-right font-medium">Nhận</th><th className="px-3 py-2 text-right font-medium">Đạt</th>
            <th className="px-3 py-2 text-right font-medium">Lỗi</th><th className="px-4 py-2 text-right font-medium">Thành tiền</th>
            {hasActions && <th className="px-4 py-2 text-right font-medium">Thao tác</th>}
          </tr></thead>
          <tbody className="divide-y divide-outline-variant/50">{entries.map(line => <tr key={line.id}>
            <td className="px-4 py-2.5"><p className="font-medium">{line.lot || 'Không có số lô'}</p>
              {line.manufacture && <p className="text-xs text-on-surface-variant">NSX {formatDate(line.manufacture)}</p>}
              {line.qualityNote && <p className="max-w-64 whitespace-pre-wrap break-words text-xs text-on-surface-variant">{line.qualityNote}</p>}
              {(line.returnedRejected ?? 0) > 0 && <p className="text-xs text-on-surface-variant">Đã trả NCC: {formatQty(line.returnedRejected!)} {line.packaging}</p>}
              {(line.replacementRequested ?? 0) > 0 && <p className="text-xs text-amber-700">Yêu cầu giao bù: {formatQty(line.replacementRequested!)} {line.packaging}</p>}
            </td>
            <td className="whitespace-nowrap px-3 py-2.5">{line.expiry ? formatDate(line.expiry) : '—'}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{formatQty(line.received)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600">{formatQty(line.received - line.rejected)}</td>
            <td className="px-3 py-2.5 text-right tabular-nums"><span className={line.rejected > 0 ? 'text-rose-600' : 'text-on-surface-variant'}>{formatQty(line.rejected)}</span>
              {line.rejected - (line.returnedRejected ?? 0) > 0 && <p className="whitespace-nowrap text-xs text-amber-700">Chờ xử lý {formatQty(line.rejected - (line.returnedRejected ?? 0))}</p>}
            </td>
            <td className="whitespace-nowrap px-4 py-2.5 text-right font-medium tabular-nums">{money(line.amount)}</td>
            {hasActions && <td className="px-4 py-2.5 text-right"><div className="flex justify-end gap-2">{rowActions.get(line.id)}</div></td>}
          </tr>)}</tbody>
          <tfoot className="border-t border-outline-variant bg-surface-container-low font-semibold"><tr>
            <th colSpan={2} className="px-4 py-2.5">Tổng cộng <span className="text-xs font-normal">({entries[0].packaging})</span></th>
            <td className="px-3 py-2.5 text-right tabular-nums">{formatQty(entries.reduce((sum, line) => sum + line.received, 0))}</td>
            <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600">{formatQty(entries.reduce((sum, line) => sum + line.received - line.rejected, 0))}</td>
            <td className="px-3 py-2.5 text-right tabular-nums">{formatQty(entries.reduce((sum, line) => sum + line.rejected, 0))}</td>
            <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{money(entries.reduce((sum, line) => sum + line.amount, 0))}</td>{hasActions && <td />}
          </tr></tfoot>
        </table></div>
      </article>)}
    </section>
    <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5" aria-labelledby="quality-totals">
      <h2 id="quality-totals" className="font-semibold">Tổng kết nhập kho</h2>
      <dl className="mt-3 space-y-2 text-sm">
        <div className="flex justify-between gap-4"><dt>{posted ? 'Số lượng được nhập kho' : 'Số lượng sẽ nhập kho'}</dt><dd className="font-semibold text-emerald-600">{quantities(line => line.received - line.rejected)}</dd></div>
        <div className="flex justify-between gap-4"><dt>Số lượng chờ xử lý</dt><dd className="font-semibold text-rose-600">{quantities(line => line.rejected - (line.returnedRejected ?? 0))}</dd></div>
        {lines.some(line => (line.returnedRejected ?? 0) > 0) && <div className="flex justify-between gap-4"><dt>Hàng lỗi đã trả NCC</dt><dd className="font-semibold">{quantities(line => line.returnedRejected ?? 0)}</dd></div>}
        {lines.some(line => (line.replacementRequested ?? 0) > 0) && <div className="flex justify-between gap-4"><dt>Đã yêu cầu giao bù</dt><dd className="font-semibold text-amber-700">{quantities(line => line.replacementRequested ?? 0)}</dd></div>}
        <div className="flex justify-between gap-4 border-t border-outline-variant pt-3"><dt>Giá trị nhập kho (chỉ hàng đạt)</dt><dd className="font-semibold">{money(lines.reduce((sum, line) => sum + line.amount, 0))}</dd></div>
      </dl>
      <p className="mt-3 text-xs text-on-surface-variant">Hàng lỗi được ghi nhận riêng trên phiếu, chưa cộng tồn và chưa tính vào giá trị nhập.</p>
    </section>
  </div>
}
