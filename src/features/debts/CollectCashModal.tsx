import { entryPlanText } from '@/utils/creditPlans'
import MoneyInput from '@/components/ui/MoneyInput'
import PermissionAction from '@/components/auth/PermissionAction'
import ModalLayout from '@/components/ui/ModalLayout'
import SectionTabs from '@/components/ui/SectionTabs'
import { useEffect, useMemo, useRef, useState } from 'react'
import Modal from '@/components/ui/Modal'
import { debtApi, type AllocationPreview, type DebtEntryListItem } from '@/api/debtApi'
import { paymentsApi } from '@/api/paymentsApi'
import { useToast } from '@/context/ToastContext'
import { formatVnd } from '@/utils/money'
import { formatDay } from '@/utils/creditLabels'
import { debtAmountProblem } from '@/utils/debtLimits'
import { describeError } from '@/api/client'
import type { PaymentResponse } from '@/api/types'
import CashReceiptModal from './CashReceiptModal'
import './collectCash.css'

interface CollectCashModalProps {
  open: boolean
  farmerProfileId: string
  customerName: string
  outstanding: number
  /** Open entries of this customer (for choosing entries by hand). */
  openEntries: DebtEntryListItem[]
  onClose: () => void
  onCollected: () => void
}

const inputClassName = 'w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500'

// FLOW_3 §7 + B-D6: cash enters through POST /api/payments/cash (DEBT_REPAYMENT); null allocations = oldest due first.
export default function CollectCashModal({ open, farmerProfileId, customerName, outstanding, openEntries, onClose, onCollected }: CollectCashModalProps) {
  const { showToast } = useToast()
  const [mode, setMode] = useState<'auto' | 'manual'>('auto')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [result, setResult] = useState<{ key: string; data: AllocationPreview | null } | null>(null)
  const [retry, setRetry] = useState(0)
  const [manual, setManual] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [receipt, setReceipt] = useState<PaymentResponse | null>(null)
  const submitting = useRef(false)

  useEffect(() => {
    if (open) {
      setMode('auto')
      setAmount('')
      setNote('')
      setResult(null)
      setManual({})
      setReceipt(null)
    }
  }, [open])

  const sortedEntries = useMemo(() => [...openEntries].sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)), [openEntries])

  const manualAllocations = useMemo(() => Object.entries(manual)
    .map(([debtEntryId, v]) => ({ debtEntryId, amount: Number(v) }))
    .filter((a) => a.amount > 0), [manual])
  const manualTotal = manualAllocations.reduce((sum, allocation) => sum + allocation.amount, 0)
  const manualInvalid = Object.entries(manual).some(([id, value]) => value.trim() !== '' && Number(value) !== 0 && debtAmountProblem(value, openEntries.find(entry => entry.id === id)?.outstandingAmount ?? 0) !== null)

  const total = mode === 'auto' ? Number(amount) || 0 : manualTotal
  // A payment can never be more than what the customer owes; say so while typing instead of after the server refuses it.
  const amountProblem = mode !== 'auto' || !amount.trim() ? null
    : outstanding <= 0 ? 'Khách hiện không còn nợ.'
    : Number(amount) > outstanding ? `Không thu quá dư nợ hiện tại (${formatVnd(outstanding)}).`
    : debtAmountProblem(amount, outstanding)
  const previewKey = JSON.stringify([farmerProfileId, outstanding, mode, total, manualAllocations])
  const current = result?.key === previewKey ? result : null
  const preview = current?.data
  const needsPreview = mode === 'auto' || manualAllocations.length > 1
  const reconciled = !needsPreview || (!!preview && preview.amount === total && preview.unallocatedAmount === 0 &&
    preview.allocations.every(a => Number.isSafeInteger(a.allocatedAmount) && a.allocatedAmount > 0 && a.allocatedAmount <= a.outstandingAmount) &&
    preview.allocations.reduce((sum, a) => sum + a.allocatedAmount, 0) === total &&
    new Set(preview.allocations.map(a => a.debtEntryId)).size === preview.allocations.length &&
    (mode === 'auto' || (preview.allocations.length === manualAllocations.length && manualAllocations.every(part =>
      preview.allocations.some(a => a.debtEntryId === part.debtEntryId && a.allocatedAmount === part.amount)))))
  useEffect(() => {
    setResult(null)
    if (!open || receipt || total <= 0 || total > outstanding || amountProblem || (mode === 'manual' && (manualInvalid || manualAllocations.length < 2))) return
    let active = true
    const timer = setTimeout(() => {
      debtApi.getAllocationPreview(farmerProfileId, total, mode === 'manual' ? manualAllocations : undefined)
        .then(data => { if (active) setResult({ key: previewKey, data }) })
        .catch(() => { if (active) setResult({ key: previewKey, data: null }) })
    }, 300)
    return () => { active = false; clearTimeout(timer) }
  }, [open, receipt, outstanding, mode, total, amountProblem, manualInvalid, manualAllocations, farmerProfileId, previewKey, retry])

  const canSubmit = Number.isSafeInteger(total) && total > 0 && total <= outstanding && !amountProblem &&
    !(mode === 'manual' && manualInvalid) && reconciled && !saving

  const submit = async () => {
    if (!canSubmit || submitting.current) return
    submitting.current = true
    setSaving(true)
    try {
      const payment = await paymentsApi.createCashPayment({
        paymentContext: 'DEBT_REPAYMENT',
        amount: total,
        farmerProfileId,
        debtAllocations: mode === 'manual' ? manualAllocations : null,
        note: note.trim() || undefined,
      })
      showToast(`Đã thu ${formatVnd(payment.amount)} — phiếu ${payment.paymentNumber}`, 'success')
      setReceipt(payment)
      onCollected()
    } catch (err) {
      showToast(describeError(err, 'Thu tiền thất bại'), 'error')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  if (open && receipt) return <CashReceiptModal payment={receipt} farmerProfileId={farmerProfileId} customerName={customerName} onClose={onClose} />

  const remaining = <p aria-live="polite" className="text-sm text-slate-600">Còn nợ sau thu: <strong className="text-emerald-800 tabular-nums">{total <= outstanding && !manualInvalid && !amountProblem ? formatVnd(outstanding - total) : 'Chưa xác định — kiểm tra số tiền thu'}</strong></p>

  return (
    <Modal open={open} busy={saving} onClose={() => { if (!submitting.current) onClose() }} title={`Thu nợ tiền mặt — ${customerName}`} widthClassName="max-w-xl">
      <ModalLayout footer={<div className="flex flex-wrap items-center justify-end gap-3">
        <span className="text-sm text-slate-600">
          Tổng thu: <strong className="text-slate-900 tabular-nums">{formatVnd(total)}</strong>
          {mode === 'manual' && manualInvalid && <span className="text-rose-600"> · số tiền phân bổ chưa hợp lệ</span>}
        </span>
        <div className="flex gap-2">
          <button type="button" disabled={saving} className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium hover:bg-slate-50" onClick={onClose}>
            Hủy
          </button>
          <PermissionAction codes={["PAYMENTS.RECEIVE_CASH"]}><button type="button" disabled={!canSubmit} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-50" onClick={submit}>
            {saving ? 'Đang thu...' : `Thu ${formatVnd(total)}`}
          </button></PermissionAction>
        </div>
      </div>} bodyClassName="space-y-4">
        {needsPreview && total > 0 && total <= outstanding && !amountProblem && !manualInvalid && !reconciled && (
          <p role={current ? 'alert' : 'status'} className="text-sm text-amber-800">
            {current ? 'Chưa đối soát được phân bổ tiền thu. ' : 'Đang đối soát phân bổ tiền thu…'}
            {current && <button type="button" className="underline" onClick={() => setRetry(n => n + 1)}>Thử lại</button>}
          </p>
        )}
        <p className="text-sm text-slate-600">
          Dư nợ hiện tại: <strong className="text-slate-900">{formatVnd(outstanding)}</strong>
        </p><SectionTabs<'auto' | 'manual'> label="Cách phân bổ tiền thu" active={mode} onChange={setMode}
          items={[{ id: 'auto', label: 'Trừ khoản đến hạn trước' }, { id: 'manual', label: 'Chọn khoản nợ' }]}
        />{mode === 'auto' ? (
          <>
            <div className="space-y-2">
              <label htmlFor="cash-amount" className="text-sm font-medium text-slate-700">Số tiền thu (đ)<span className="text-rose-600 ml-0.5">*</span></label>
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <MoneyInput id="cash-amount" className={`${inputClassName} ${amountProblem ? 'border-rose-400' : ''}`} value={amount} onChange={setAmount} aria-invalid={amountProblem ? true : undefined} aria-describedby={amountProblem ? 'cash-amount-error' : undefined} autoFocus />
                </div>
                <button type="button" disabled={outstanding <= 0} className="rounded-lg border border-emerald-200 px-3 py-2 text-sm font-medium text-emerald-800 disabled:opacity-50" onClick={() => setAmount(String(outstanding))}>Trả hết {formatVnd(outstanding)}</button>
              </div>
              {remaining}
              {amountProblem && <p id="cash-amount-error" aria-live="polite" className="text-xs text-rose-600">{amountProblem}</p>}
            </div>
            {preview && reconciled && !amountProblem && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 text-sm">
                <table className="cash-allocation-preview w-full text-left text-xs sm:text-sm">
                  <caption className="px-3 py-2 text-left text-sm font-semibold text-slate-700">Xem trước phân bổ</caption>
                  <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-1 sm:p-2">Khoản nợ</th><th className="p-1 sm:p-2">Hạn trả</th><th className="p-1 sm:p-2 text-right">Trừ</th><th className="p-1 sm:p-2 text-right">Còn lại</th></tr></thead>
                  <tbody>{preview.allocations.map(a => <tr key={a.debtEntryId} className="border-t border-slate-100">
                    <td className="p-1 sm:p-2 font-mono" title={a.entryNumber}><span aria-hidden="true" className="sm:hidden">…{a.entryNumber.slice(-4)}</span><span className="sr-only sm:not-sr-only">{a.entryNumber}</span></td><td className="p-1 sm:p-2 whitespace-nowrap">{formatDay(a.dueDate)}</td>
                    <td className="p-1 sm:p-2 text-right tabular-nums whitespace-nowrap">{formatVnd(a.allocatedAmount)}</td><td className="p-1 sm:p-2 text-right font-semibold tabular-nums whitespace-nowrap">{formatVnd(a.outstandingAmount - a.allocatedAmount)}</td>
                  </tr>)}</tbody>
                </table>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>Tổng tiền thu: <strong>{formatVnd(total)}</strong></span><button type="button" disabled={outstanding <= 0} className="rounded-lg border border-emerald-200 px-3 py-2 font-medium text-emerald-800 disabled:opacity-50" onClick={() => setManual(Object.fromEntries(sortedEntries.map(e => [e.id, String(e.outstandingAmount)])))}>Trả hết {formatVnd(outstanding)}</button></div>
            {remaining}
            {total > outstanding && <p role="alert" className="text-xs text-rose-600">Không thu quá dư nợ hiện tại ({formatVnd(outstanding)}).</p>}
          <div className="rounded-lg border border-slate-200 text-sm max-h-72 overflow-y-auto">
            {openEntries.length === 0 ? (
              <p className="px-3 py-4 text-slate-500">Khách không có khoản nợ đang mở.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {sortedEntries.map((e) => {
                  const v = manual[e.id] ?? ''
                  const problem = Number(v) > e.outstandingAmount ? `Không thu quá số còn nợ của khoản này (${formatVnd(e.outstandingAmount)}).` : v.trim() && Number(v) !== 0 ? debtAmountProblem(v, e.outstandingAmount) : null
                  const over = Boolean(problem)
                  return (
                    <li key={e.id} className="px-3 py-3 grid grid-cols-[auto_minmax(0,1fr)] sm:grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2">
                      <input type="checkbox" aria-label={`Chọn khoản ${e.entryNumber}`} checked={Number(v) > 0} onChange={event => setManual(m => ({ ...m, [e.id]: event.target.checked ? String(e.outstandingAmount) : '' }))} className="mt-1 h-4 w-4 accent-emerald-600" />
                      <div className="min-w-0">
                        <div className="font-mono">{e.entryNumber}</div>
                        <div className={`text-xs ${e.isOverdue ? 'text-rose-600' : 'text-slate-500'}`}>
                          {entryPlanText(e.interest) && `${entryPlanText(e.interest)} · `}hạn {formatDay(e.dueDate)} · còn {formatVnd(e.outstandingAmount)}
                        </div>
                        {e.isOverdue && <p className="mt-1 text-xs font-semibold text-rose-700">Quá hạn {e.overdueDays} ngày</p>}
                        {e.interest && (e.interest.planType || e.interest.interestOutstanding > 0 || e.interest.overdueInterestOutstanding > 0) && <p className="mt-1 text-xs text-slate-600">Gốc {formatVnd(e.interest.principalOutstanding)} · Lãi {formatVnd(e.interest.interestOutstanding)} · Lãi trễ {formatVnd(e.interest.overdueInterestOutstanding)}</p>}
                      </div>
                      <div className="col-start-2 sm:col-start-auto ml-auto space-y-1">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          className="text-xs text-emerald-700 hover:underline"
                          onClick={() => setManual((m) => ({ ...m, [e.id]: String(e.outstandingAmount) }))}
                        >
                          Trả hết
                        </button>
                        <div>
                          <MoneyInput
                            aria-invalid={problem ? true : undefined}
                            aria-describedby={`cash-entry-${e.id}-remaining`}
                            title={problem || undefined}
                            aria-label={`Số tiền trả cho ${e.entryNumber}`}
                            className={`w-32 h-9 px-2 text-right rounded-lg border text-sm ${over ? 'border-rose-400' : 'border-slate-200'}`}
                            value={v}
                            onChange={(digits) => setManual((m) => ({ ...m, [e.id]: digits }))}
                          />
                        </div>
                      </div>
                        <p id={`cash-entry-${e.id}-remaining`} className={`text-right text-xs ${problem ? 'text-rose-600' : 'text-slate-500'}`}>{problem || `Còn lại ${formatVnd(e.outstandingAmount - (Number(v) || 0))}`}</p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
          </div>
        )}
        {preview && preview.allocations.length > 1 && preview.toPrincipal != null && preview.toInterest != null && preview.interestSaved != null && (
          <p aria-live="polite" className="text-sm">
            Trừ gốc {formatVnd(preview.toPrincipal)}, trả lãi {formatVnd(preview.toInterest)}.
            {' '}Lãi dự kiến tiết kiệm {formatVnd(preview.interestSaved)}.
          </p>
        )}
        {mode === 'manual' && !manualInvalid && manualAllocations.length === 1 && (
          <SinglePreview key={manualAllocations[0].debtEntryId + ':' + total} id={manualAllocations[0].debtEntryId} amount={total} />
        )}
        {mode === 'auto' && preview?.amount === total && preview.allocations.length === 1 && !preview.unallocatedAmount && (
          <SinglePreview key={preview.allocations[0].debtEntryId + ':' + total} id={preview.allocations[0].debtEntryId} amount={total} />
        )}
        <label className="block space-y-1">
          <span className="text-sm font-medium text-slate-700">Ghi chú</span>
          <input className={inputClassName} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      </ModalLayout>
    </Modal>
  )
}
function SinglePreview({ id, amount }: { id: string; amount: number }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof debtApi.prepayPreview>>>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      debtApi.prepayPreview(id, amount).then((result) => { if (active) setData(result) })
        .catch(() => { if (active) setFailed(true) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [id, amount])
  if (!data) return <p role="status">{failed ? 'Chưa xem được phân bổ. Kiểm tra lại dư nợ trước khi thu.' : 'Đang tính phân bổ…'}</p>
  return <div role="status" className="rounded-lg bg-emerald-50 p-3 text-sm tabular-nums text-emerald-950">
    <p>Thu lãi {formatVnd(data.toInterest)} · Thu gốc {formatVnd(data.toPrincipal)}</p>
    <p>Kỳ này còn {formatVnd(data.remainingTotal)} (gốc {formatVnd(data.remainingPrincipal)}, lãi {formatVnd(data.remainingInterest)})</p>
    <p>Cả khoản mua còn lãi dự kiến {formatVnd(data.upcomingInterestAfter)} · Tiết kiệm dự kiến <strong>{formatVnd(data.interestSaved)}</strong></p>
  </div>
}
