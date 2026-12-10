import { useEffect, useState } from 'react'
import { api } from '@/api/client'
import { useWriteOperation } from '@/api/useWriteOperation'
import { formatVnd } from '@/utils/money'
import { describeApiError } from '@/utils/apiError'
import PermissionAction from '@/components/auth/PermissionAction'
import Select from '@/components/ui/Select'

type Collection = { id: string; deliveryId: string; deliveryNumber: string; driverUserId: string; driverName: string; amount: number; remittedAmount: number; collectedAt: string }
type Remittance = { id: string; collectionId: string; amount: number; receiverName: string; receivedAt: string; note: string | null }
type DriverSummary = { driverUserId: string; driverName: string; amountToCollect: number; collected: number; directToStore: number; cashHeld: number; remitted: number }

export default function CodReconciliation() {
  const [rows, setRows] = useState<Collection[]>([])
  const [history, setHistory] = useState<Remittance[]>([])
  const [summary, setSummary] = useState<DriverSummary[]>([])
  const [driver, setDriver] = useState('')
  const [amounts, setAmounts] = useState<Record<string, number>>({})
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const operation = useWriteOperation()
  async function load() {
    try {
      const [collections, remittances, totals] = await Promise.all([api<Collection[]>('/api/payments/cod'), api<Remittance[]>('/api/payments/cod/history'), api<DriverSummary[]>('/api/payments/cod/summary')])
      setRows(collections); setHistory(remittances); setSummary(totals)
    } catch (e) { setError(describeApiError(e)) }
  }
  useEffect(() => { void load() }, [])
  const visible = rows.filter(r => !driver || r.driverUserId === driver)
  const total = Object.values(amounts).reduce((s, a) => s + a, 0)
  async function remit() {
    if (busy || total <= 0) return
    setBusy(true); setError('')
    try {
      await api('/api/payments/cod/remit', { method: 'POST', body: JSON.stringify(operation.keyed({ items: Object.entries(amounts).filter(([, amount]) => amount > 0).map(([collectionId, amount]) => ({ collectionId, amount })), note: note.trim() || null })) })
      operation.clear(); setAmounts({}); setNote(''); await load()
    } catch (e) { setError(describeApiError(e)) } finally { setBusy(false) }
  }
  return <section className="space-y-4" aria-label="Đối soát COD theo tài xế">
    <h2 className="font-bold text-lg">Đối soát tiền COD</h2>
    <p className="text-sm text-on-surface-variant">Chỉ xác nhận khi đã nhận tiền mặt thực tế. Khách đã trả tiền được ghi nhận từ lúc tài xế thu; đối soát chuyển tiền về quỹ.</p>
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr>{['Tài xế', 'Cần thu', 'Đã thu', 'Về cửa hàng trực tiếp', 'Đã bàn giao', 'Tiền mặt chờ đối soát'].map(h => <th key={h} className="p-2 text-left">{h}</th>)}</tr></thead>
      <tbody>{summary.map(s => <tr key={s.driverUserId} className="border-t border-outline-variant"><td className="p-2">{s.driverName}</td>{[s.amountToCollect, s.collected, s.directToStore, s.remitted, s.cashHeld].map((v, i) => <td className="p-2 tabular-nums" key={i}>{formatVnd(v)}</td>)}</tr>)}</tbody></table></div>
    <Select value={driver} onChange={e => { setDriver(e.target.value); setAmounts({}) }} aria-label="Lọc tài xế đối soát"><option value="">Tất cả tài xế</option>{summary.map(s => <option key={s.driverUserId} value={s.driverUserId}>{s.driverName}</option>)}</Select>
    <button type="button" disabled={busy} onClick={() => setAmounts(Object.fromEntries(visible.filter(r => r.amount > r.remittedAmount).map(r => [r.id, r.amount - r.remittedAmount])))} className="text-primary text-sm font-bold">Chọn toàn bộ tiền chưa bàn giao</button>
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="p-2 text-left">Phiếu giao / tài xế</th><th>Đã thu</th><th>Đã bàn giao</th><th>Trạng thái đối soát</th><th>Số tiền nhận thực tế</th></tr></thead>
      <tbody>{visible.map(r => <tr key={r.id} className="border-t border-outline-variant"><td className="p-2">{r.deliveryNumber}<div className="text-xs text-on-surface-variant">{r.driverName} · {new Date(r.collectedAt).toLocaleString('vi-VN')}</div></td>
        <td className="p-2 text-right">{formatVnd(r.amount)}</td><td className="p-2 text-right">{formatVnd(r.remittedAmount)}</td><td className="p-2">{r.remittedAmount >= r.amount ? 'Đã đối soát' : r.remittedAmount > 0 ? 'Đối soát một phần' : 'Chờ đối soát'}</td><td className="p-2 text-right"><input aria-label={`Tiền thực nhận ${r.deliveryNumber}`} type="number" min={0} max={r.amount - r.remittedAmount} value={amounts[r.id] ?? 0} disabled={busy || r.amount === r.remittedAmount}
          onChange={e => setAmounts(a => ({ ...a, [r.id]: Math.max(0, Math.min(r.amount - r.remittedAmount, Number(e.target.value))) }))} className="w-32 rounded border border-outline-variant bg-surface p-2 text-right" /></td></tr>)}</tbody></table></div>
    <textarea aria-label="Ghi chú đối soát" placeholder="Ghi chú ca làm việc / bàn giao" value={note} maxLength={1000} onChange={e => setNote(e.target.value)} className="w-full rounded border border-outline-variant bg-surface p-2" />
    {error && <p role="alert" className="text-rose-600 text-sm">{error}</p>}
    <PermissionAction codes={['PAYMENTS.RECEIVE_CASH']}><button type="button" disabled={busy || total <= 0} onClick={remit} className="bg-primary text-on-primary font-bold rounded-lg px-4 py-2 disabled:opacity-50">{busy ? 'Đang đối soát…' : `Xác nhận đã nhận ${formatVnd(total)}`}</button></PermissionAction>
    <details><summary className="font-bold cursor-pointer">Lịch sử đối soát</summary><ul className="text-sm space-y-2 mt-3">{history.map(r => <li key={r.id}>{new Date(r.receivedAt).toLocaleString('vi-VN')} · {r.receiverName} · {formatVnd(r.amount)} {r.note && `· ${r.note}`}</li>)}</ul></details>
  </section>
}
