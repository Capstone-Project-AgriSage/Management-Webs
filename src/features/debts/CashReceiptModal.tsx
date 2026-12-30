import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { debtApi } from '@/api/debtApi'
import type { PaymentResponse } from '@/api/types'
import Modal from '@/components/ui/Modal'
import ModalLayout from '@/components/ui/ModalLayout'
import { formatVnd } from '@/utils/money'
import { vnDateTime } from '@/utils/date'
import './cashReceipt.css'

/** The receipt uses the saved payment, never the allocation preview. */
export default function CashReceiptModal({ payment, farmerProfileId, customerName, onClose, reprint = false }: {
  payment: PaymentResponse; farmerProfileId: string; customerName: string; onClose: () => void
  /** Opened again from the payment history, not right after taking the money. */
  reprint?: boolean
}) {
  const heading = payment.paymentMethod === 'CASH' ? 'BIÊN NHẬN THU NỢ TIỀN MẶT' : 'BIÊN NHẬN THU NỢ'
  const recorded = payment.debtBalanceAfter
  const [balance, setBalance] = useState<{ amount: number; at: string } | null>(null)
  const [balanceError, setBalanceError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    // The ledger already says what was owed right after this repayment; a receipt printed later must not show today's debt.
    if (recorded != null) return
    let active = true
    debtApi.getCustomerDebt(farmerProfileId).then(account => {
      if (active) { setBalance({ amount: account.currentBalance, at: new Date().toISOString() }); setBalanceError(false) }
    }).catch(() => { if (active) setBalanceError(true) })
    return () => { active = false }
  }, [farmerProfileId, retry, recorded])

  const allocations = payment.allocations.filter(a => a.allocationType === 'DEBT' && a.status === 'ACTIVE')
  const lines = [
    heading, payment.paymentNumber,
    `Khách hàng: ${payment.payerName || customerName}`,
    `Thời gian: ${vnDateTime(payment.confirmedAt || payment.initiatedAt)}`,
    `Đã thu: ${formatVnd(payment.amount)}`,
    ...allocations.map(a => `${a.entryNumber || a.debtEntryId}: ${formatVnd(a.allocatedAmount)}`),
    ...(recorded != null ? [`Còn nợ sau thu: ${formatVnd(recorded)}`] : balance ? [`Còn nợ sau thu: ${formatVnd(balance.amount)}`, `Dư nợ đối soát lúc ${vnDateTime(balance.at, true)}`] : ['Chưa tải được dư nợ sau thu.']),
    ...(payment.note ? [`Ghi chú: ${payment.note}`] : []),
  ]
  const text = lines.join('\n')
  const download = () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `bien-nhan-${payment.paymentNumber.replace(/[^a-zA-Z0-9_-]/g, '-')}.txt`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const share = async () => {
    setError('')
    try { await navigator.share({ title: `Biên nhận ${payment.paymentNumber}`, text }) }
    catch (err) { if (!(err instanceof DOMException && err.name === 'AbortError')) setError('Chưa gửi được biên nhận. Bạn có thể tải biên nhận để gửi cho khách.') }
  }
  const receiptDocument = <article className="cash-receipt-document space-y-4 text-sm text-slate-900">
    <div className="text-center"><h3 className="text-lg font-bold">{heading}</h3><p className="font-mono">{payment.paymentNumber}</p></div>
    <p>Khách hàng: <strong>{payment.payerName || customerName}</strong></p>
    <p>Thời gian: {vnDateTime(payment.confirmedAt || payment.initiatedAt)}</p>
    <p className="text-lg">Đã thu: <strong>{formatVnd(payment.amount)}</strong></p>
    <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr className="border-b"><th className="py-2">Khoản nợ</th><th className="py-2 text-right">Đã trừ</th></tr></thead>
      <tbody>{allocations.map(a => <tr key={a.id} className="border-b border-slate-100"><td className="py-2 font-mono">{a.entryNumber || a.debtEntryId}</td><td className="py-2 text-right tabular-nums">{formatVnd(a.allocatedAmount)}</td></tr>)}</tbody>
    </table></div>
    {recorded != null ? <p>Còn nợ sau thu: <strong>{formatVnd(recorded)}</strong></p> : balance ? <div><p>Còn nợ sau thu: <strong>{formatVnd(balance.amount)}</strong></p><p className="mt-1 text-xs text-slate-500">Dư nợ đối soát lúc {vnDateTime(balance.at, true)}</p></div> : <p>{balanceError ? 'Chưa tải được dư nợ sau thu.' : 'Đang tải dư nợ sau thu…'}</p>}
    {payment.note && <p className="whitespace-pre-wrap break-words">Ghi chú: {payment.note}</p>}
    <div className="flex justify-around pt-8 text-center"><p>Người nộp tiền<br /><span className="text-xs">(Ký, ghi rõ họ tên)</span></p><p>Người thu tiền<br /><span className="text-xs">(Ký, ghi rõ họ tên)</span></p></div>
  </article>
  return <>
    <Modal open onClose={onClose} title={reprint ? 'Biên nhận thu nợ' : 'Đã thu tiền — Biên nhận'} widthClassName="max-w-xl">
      <ModalLayout bodyClassName="space-y-4" footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={onClose}>Đóng</button>
        <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={download}>Tải biên nhận</button>
        {typeof navigator.share === 'function' && <button type="button" className="rounded-lg border px-3 py-2 text-sm" onClick={() => void share()}>Gửi biên nhận</button>}
        <button type="button" className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white" onClick={() => {
          setError('')
          try { window.print() } catch { setError('Không mở được hộp thoại in. Tiền đã được ghi nhận; bạn có thể thử in lại.') }
        }}>In biên nhận</button>
      </div>}>
        {!reprint && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Đã ghi nhận tiền mặt. In hoặc tải biên nhận để giao cho khách.</p>}
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {balanceError && <p role="alert" className="text-sm text-amber-800">Tiền đã được ghi nhận. Chưa tải được dư nợ. <button type="button" className="underline" onClick={() => { setBalanceError(false); setRetry(n => n + 1) }}>Thử lại</button></p>}
        {receiptDocument}
      </ModalLayout>
    </Modal>
    {createPortal(<div className="cash-receipt-print">{receiptDocument}</div>, window.document.body)}
  </>
}
