import { useEffect, useState } from 'react'
import { paymentsApi } from '@/api/paymentsApi'
import type { PaymentResponse } from '@/api/types'
import CashReceiptModal from '@/features/debts/CashReceiptModal'
import { usePermission } from '@/context/PermissionContext'
import { describeApiError } from '@/utils/apiError'
import { formatVnd } from '@/utils/money'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { paymentLink } from './paymentLink'
import { vnDateTime } from '@/utils/date'
import { PAYMENT_METHOD_LABEL, label } from '@/utils/creditLabels'

const statusLabels: Record<string, string> = { PENDING: 'Chờ thanh toán', PAID: 'Đã thanh toán', FAILED: 'Thất bại', CANCELLED: 'Đã hủy', PARTIALLY_REFUNDED: 'Đã hoàn một phần', REFUNDED: 'Đã hoàn tiền' }
export default function PaymentDetailModal({ paymentId, onClose, onChanged }: { paymentId: string; onClose: () => void; onChanged: () => void }) {
  const { has } = usePermission()
  const [payment, setPayment] = useState<PaymentResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [review, setReview] = useState<'cancel' | 'confirm' | 'reject' | 'reverse' | null>(null)
  const [receiptOpen, setReceiptOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [bankCode, setBankCode] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    paymentsApi.getPayment(paymentId, controller.signal).then(data => { if (!controller.signal.aborted) setPayment(data) })
      .catch(err => { if (!controller.signal.aborted) setError(describeApiError(err, 'Không tải được phiếu thanh toán')) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [paymentId])
  const run = async (kind: 'sync' | 'cancel' | 'confirm' | 'reject' | 'reverse') => {
    if (!payment || busy) return
    setBusy(true); setError(''); setMessage('')
    try {
      const updated = kind === 'sync' ? await paymentsApi.syncPayment(payment.id)
        : kind === 'confirm' ? await paymentsApi.confirmPayment(payment.id, bankCode.trim() || undefined)
          : kind === 'reverse' ? await paymentsApi.reverseDebtPayment(payment.id, reason.trim())
          : kind === 'reject' ? await paymentsApi.rejectPayment(payment.id, reason.trim())
            : await paymentsApi.cancelPayment(payment.id, reason)
      setPayment(updated)
      setMessage(kind === 'reverse' ? 'Đã hủy ghi nhận khoản thu. Số tiền đã được cộng lại vào công nợ của khách.' : kind === 'sync' ? `Trạng thái từ payOS: ${statusLabels[updated.status] ?? updated.status}.` : `Trạng thái phiếu: ${statusLabels[updated.status] ?? updated.status}.`)
      setReview(null)
      onChanged()
    } catch (err) { setError(describeApiError(err, kind === 'sync' ? 'Không đồng bộ được trạng thái payOS' : 'Không cập nhật được phiếu thanh toán')) }
    finally { setBusy(false) }
  }
  const checkoutUrl = paymentLink(payment?.checkoutUrl)
  const proofUrl = payment?.proofFileUrl?.startsWith('https://') ? payment.proofFileUrl : null
  const isPaidDebt = payment?.status === 'PAID' && payment.paymentContext === 'DEBT_REPAYMENT'
  const canReverse = isPaidDebt && payment.paymentMethod !== 'PAYOS' && has('DEBT.ADJUST')
  const statusText = !payment ? '' : payment.reversedAt ? 'Đã hủy ghi nhận' : payment.status === 'PENDING' && payment.paymentMethod === 'BANK_TRANSFER' ? 'Chờ xác nhận' : statusLabels[payment.status] ?? payment.status
  const reviewText = review === 'confirm' ? { title: 'Xác nhận chuyển khoản trả công nợ', action: 'Xác nhận đã nhận tiền', note: 'Xác nhận sau khi kiểm tra tiền đã vào tài khoản ngân hàng. Công nợ được cập nhật khi xác nhận thành công.' }
    : review === 'reject' ? { title: 'Từ chối chuyển khoản trả công nợ', action: 'Từ chối phiếu', note: 'Phiếu sẽ chuyển sang trạng thái thất bại.' }
      : review === 'reverse' ? { title: 'Hủy ghi nhận khoản thu nợ', action: 'Hủy ghi nhận', note: 'Chỉ dùng khi phiếu bị ghi sai (nhầm số tiền, nhầm khách, tiền chưa vào tài khoản). Số tiền này được cộng lại đúng vào các khoản nợ đã trừ và khách được thông báo.' }
        : { title: 'Hủy phiếu thanh toán đang chờ', action: 'Hủy phiếu', note: 'Phiếu đã thu tiền không thể hủy bằng thao tác này.' }
  return <>
    <DetailModal open onClose={onClose} busy={busy} widthClassName="max-w-3xl">
      <ModalLayout header={<h2 className="text-lg font-semibold text-slate-900">Phiếu thanh toán {payment?.paymentNumber ?? ''}</h2>} footer={<div className="flex flex-wrap justify-end gap-3">
        {payment?.status === 'PENDING' && payment.paymentMethod === 'PAYOS' && has('PAYMENTS.SYNC') && <button type="button" disabled={busy} onClick={() => void run('sync')} className="min-h-[42px] rounded-[10px] bg-primary-dark px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Đang đồng bộ...' : 'Đồng bộ payOS'}</button>}
        {payment?.status === 'PENDING' && payment.paymentMethod === 'BANK_TRANSFER' && payment.paymentContext === 'DEBT_REPAYMENT' && has('BANK_PAYMENTS.CONFIRM') && <button type="button" disabled={busy} onClick={() => { setReason(''); setError(''); setReview('confirm') }} className="min-h-[42px] rounded-[10px] bg-primary-dark px-4 text-sm font-semibold text-white disabled:opacity-50">Xác nhận chuyển khoản</button>}
        {payment?.status === 'PENDING' && payment.paymentMethod === 'BANK_TRANSFER' && payment.paymentContext === 'DEBT_REPAYMENT' && has('BANK_PAYMENTS.REJECT') && <button type="button" disabled={busy} onClick={() => { setReason(''); setError(''); setReview('reject') }} className="min-h-[42px] rounded-[10px] border border-red-200 px-4 text-sm font-semibold text-red-700 disabled:opacity-50">Từ chối chuyển khoản</button>}
        {payment?.status === 'PENDING' && payment.paymentMethod !== 'PAYOS' && has('PAYMENTS.CANCEL') && <button type="button" disabled={busy} onClick={() => { setReason(''); setError(''); setReview('cancel') }} className="min-h-[42px] rounded-[10px] border border-red-200 px-4 text-sm font-semibold text-red-700 disabled:opacity-50">Hủy phiếu thanh toán</button>}
        {canReverse && <button type="button" disabled={busy} onClick={() => { setReason(''); setError(''); setReview('reverse') }} className="min-h-[42px] rounded-[10px] border border-red-200 px-4 text-sm font-semibold text-red-700 disabled:opacity-50">Hủy ghi nhận khoản thu</button>}
        {isPaidDebt && payment.payerFarmerProfileId && <button type="button" disabled={busy} onClick={() => setReceiptOpen(true)} className="min-h-[42px] rounded-[10px] border border-slate-200 px-4 text-sm font-semibold disabled:opacity-50">In biên nhận</button>}
        <button type="button" disabled={busy} onClick={onClose} className="min-h-[42px] rounded-[10px] border border-slate-200 px-4 text-sm disabled:opacity-50">Đóng</button>
      </div>} bodyClassName="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
        {loading ? <p role="status" className="py-8 text-center text-sm text-slate-500">Đang tải phiếu thanh toán...</p> : payment && <>
          {payment.reversedAt && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Đã hủy ghi nhận lúc {vnDateTime(payment.reversedAt)}{payment.reversedBy ? ` bởi ${payment.reversedBy}` : ''}. Lý do: {payment.reversalReason}</p>}
          <div className={proofUrl ? 'grid min-w-0 grid-cols-1 gap-5 md:grid-cols-2' : ''}>
          {proofUrl ? <section aria-label="Ảnh giao dịch" className="min-w-0 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Ảnh giao dịch</h3>
            <a href={proofUrl} target="_blank" rel="noopener noreferrer" className="block rounded-lg border border-slate-200 bg-slate-50 p-2"><img src={proofUrl} alt="Chứng từ chuyển khoản do người nhập tải lên" className="mx-auto max-h-96 max-w-full object-contain" /></a>
            <p className="text-[13px] text-slate-500">Bấm ảnh để xem lớn. Đối chiếu số tiền, mã giao dịch và sao kê trước khi xác nhận.</p>
          </section> : payment.paymentMethod === 'BANK_TRANSFER' && <p className="mb-4 rounded-lg bg-slate-50 p-3 text-[13px] text-slate-500">Phiếu này chưa có ảnh giao dịch. Kiểm tra trực tiếp sao kê ngân hàng trước khi xác nhận.</p>}
          <dl className={proofUrl ? 'grid grid-cols-1 gap-4 text-sm' : 'grid grid-cols-1 gap-4 text-sm sm:grid-cols-2'}>
            {[['Số tiền', formatVnd(payment.amount)], ['Trạng thái', statusText], ['Phương thức', label(PAYMENT_METHOD_LABEL, payment.paymentMethod)], ['Mục đích', payment.paymentContext === 'DEBT_REPAYMENT' ? 'Trả công nợ' : 'Thanh toán đơn hàng'], ['Mã giao dịch ngân hàng', payment.bankTransactionCode ?? '—'], ['Nội dung chuyển khoản', payment.reference ?? '—'], ['Ghi chú', payment.note ?? '—'], ['Người thanh toán', payment.payerName ?? 'Khách lẻ'], [payment.paymentMethod === 'BANK_TRANSFER' ? 'Ngày chuyển' : 'Ngày khởi tạo', vnDateTime(payment.initiatedAt)], ['Ngày xác nhận', payment.confirmedAt ? vnDateTime(payment.confirmedAt) : '—']].map(([label, value]) => <div key={label}><dt className="text-slate-500">{label}</dt><dd className="mt-1 font-semibold break-words">{value}</dd></div>)}
          </dl>
          </div>
          {payment.paymentMethod === 'PAYOS' && payment.status === 'PENDING' && checkoutUrl && <a href={checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[42px] items-center rounded-[10px] border border-primary px-4 text-sm font-semibold text-primary">Mở liên kết thanh toán payOS</a>}
          {payment.paymentMethod === 'PAYOS' && payment.status === 'PENDING' && <p className="text-xs text-slate-500">Trạng thái chỉ được cập nhật khi payOS xác nhận. Liên kết payOS được hủy bởi khách hàng hoặc hết hạn.</p>}
          {payment.allocations.length > 0 && <div className="overflow-x-auto rounded-xl border border-slate-200"><table className="w-full text-left text-sm"><thead className="bg-slate-50"><tr><th className="p-3">Phân bổ</th><th className="p-3 text-right">Số tiền</th><th className="p-3">Trạng thái</th></tr></thead><tbody>{payment.allocations.map(item => <tr key={item.id} className="border-t border-slate-100"><td className="p-3">{item.orderNumber ?? item.entryNumber ?? '—'}</td><td className="p-3 text-right">{formatVnd(item.allocatedAmount)}</td><td className="p-3">{item.status === 'ACTIVE' ? 'Hiệu lực' : 'Đã đảo'}</td></tr>)}</tbody></table></div>}
        </>}
      </ModalLayout>
    </DetailModal>
    <ConfirmModal open={review !== null} title={reviewText.title} message={payment && <p>{payment.paymentNumber} · {formatVnd(payment.amount)}. {reviewText.note}</p>} confirmLabel={reviewText.action} cancelLabel="Quay lại" tone={review === 'confirm' ? 'primary' : 'danger'} busy={busy} confirmDisabled={((review === 'reject' || review === 'reverse') && !reason.trim()) || (review === 'confirm' && !payment?.bankTransactionCode && !bankCode.trim())} onClose={() => setReview(null)} onConfirm={() => { if (review) void run(review) }}>
      {review === 'confirm' && !payment?.bankTransactionCode && <label className="block text-sm text-slate-700">Mã giao dịch ngân hàng đã đối soát *<input id="confirm-bank-code" value={bankCode} maxLength={150} onChange={event => setBankCode(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 p-3" /><span className="mt-1 block text-xs text-slate-500">Phiếu cũ chưa có mã. Nhập mã trên sao kê trước khi ghi thu; không dùng nội dung chuyển khoản thay cho mã giao dịch.</span></label>}
      {review !== 'confirm' && <label className="block text-sm text-slate-700">{review === 'reject' ? 'Lý do từ chối *' : review === 'reverse' ? 'Lý do hủy ghi nhận *' : 'Lý do hủy'}<textarea value={reason} maxLength={500} onChange={event => setReason(event.target.value)} rows={3} className="mt-1 w-full rounded-[10px] border border-slate-200 p-3" /></label>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </ConfirmModal>
    {receiptOpen && isPaidDebt && payment.payerFarmerProfileId && <CashReceiptModal reprint payment={payment} farmerProfileId={payment.payerFarmerProfileId} customerName={payment.payerName ?? 'Khách hàng'} onClose={() => setReceiptOpen(false)} />}
  </>
}
