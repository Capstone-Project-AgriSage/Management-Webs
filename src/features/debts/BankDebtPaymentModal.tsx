import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ImagePlus, X } from 'lucide-react'
import Modal from '@/components/ui/Modal'
import ModalLayout from '@/components/ui/ModalLayout'
import MoneyInput from '@/components/ui/MoneyInput'
import DateInput from '@/components/ui/DateInput'
import { paymentsApi } from '@/api/paymentsApi'
import { describeApiError } from '@/utils/apiError'
import { debtAmountProblem } from '@/utils/debtLimits'
import { todayVn } from '@/utils/creditLabels'
import { formatVnd } from '@/utils/money'
import { useDetailBusy } from '@/hooks/useDetailBusy'

import { completePreview } from './allocationReview'
import AllocationBreakdown from './AllocationBreakdown'
import { debtApi, type AllocationPreview } from '@/api/debtApi'

const field = 'h-10 w-full rounded-lg border border-slate-200 px-3 text-sm'
const imageTypes = ['image/jpeg', 'image/png', 'image/webp']

export default function BankDebtPaymentModal({ expectedVersion, farmerProfileId, customerName, outstanding, pending, onClose, onRecorded, onConflict }: {
  onConflict: (message: string) => void
  expectedVersion?: number; farmerProfileId: string; customerName: string; outstanding: number; pending: { count: number; total: number }; onClose: () => void; onRecorded: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [proofUrl, setProofUrl] = useState('')
  const [amount, setAmount] = useState('')
  const [retry, setRetry] = useState(0)
  const [allocation, setAllocation] = useState<AllocationPreview | null>()
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      if (!debtAmountProblem(amount, outstanding)) debtApi.getAllocationPreview(farmerProfileId, Number(amount))
        .then(p => { if (active) setAllocation(p) }).catch(() => { if (active) setAllocation(null) })
    }, 250)
    return () => { active = false; clearTimeout(timer) }
  }, [amount, outstanding, farmerProfileId, expectedVersion, retry])
  const ready = completePreview(allocation, Number(amount)) && allocation.accountVersion === expectedVersion
  const [date, setDate] = useState(todayVn())
  const [code, setCode] = useState('')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const picker = useRef<HTMLInputElement>(null)
  useDetailBusy(busy)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const choose = (next?: File) => {
    if (!next || submitting.current) return
    if (!imageTypes.includes(next.type) || next.size > 5 * 1024 * 1024 || next.size === 0) {
      setError('Chọn ảnh JPG, PNG hoặc WebP, dung lượng tối đa 5 MB.')
      return
    }
    setFile(next); setPreview(URL.createObjectURL(next)); setProofUrl(''); setError('')
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting.current) return
    if (!ready || expectedVersion == null) return
    const problem = debtAmountProblem(amount)
    if (!file) { setError('Thêm ảnh giao dịch trước khi gửi chờ xác nhận.'); return }
    if (problem || Number(amount) > outstanding) { setError(problem || 'Số tiền vượt dư nợ hiện tại.'); return }
    if (!code.trim()) { setError('Nhập mã giao dịch trên chứng từ ngân hàng.'); return }
    if (date && date > todayVn()) { setError('Ngày chuyển không được ở tương lai.'); return }
    submitting.current = true; setBusy(true); setError('')
    try {
      const url = proofUrl || (await paymentsApi.uploadBankProof(file)).url
      setProofUrl(url)
      await paymentsApi.createBankDebtPayment({ expectedVersion, farmerProfileId, amount: Number(amount), paymentDate: date ? `${date}T00:00:00+07:00` : null,
        bankTransactionCode: code.trim(), reference: reference.trim() || null, note: note.trim() || null, proofFileUrl: url })
      onRecorded()
    } catch (err) {
      const detail = describeApiError(err, 'Không gửi được chuyển khoản. Kiểm tra thông tin rồi thử lại.')
      if ((err as { status?: number })?.status === 409) onConflict(detail)
      else setError(detail)
    }
    finally { submitting.current = false; setBusy(false) }
  }
  return <Modal open title="Gửi chuyển khoản chờ xác nhận" busy={busy} onClose={onClose} widthClassName="max-w-2xl">
    <form onSubmit={submit} onPaste={event => {
      const image = Array.from(event.clipboardData.files).find(item => item.type.startsWith('image/'))
      if (image) { event.preventDefault(); choose(image) }
    }}>
      <ModalLayout footer={<>
        <button type="button" disabled={busy} onClick={onClose} className="h-10 rounded-lg border border-slate-200 px-4 text-sm disabled:opacity-50">Hủy</button>
        <button type="submit" disabled={busy || !ready} className="h-10 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Đang gửi…' : 'Gửi chờ xác nhận'}</button>
      </>} bodyClassName="space-y-4">
        <p className="text-sm text-slate-700"><strong>{customerName}</strong> · Đang nợ <strong className="tabular-nums">{formatVnd(outstanding)}</strong></p>
        <p className="text-[13px] text-slate-500">Chưa trừ nợ khi gửi. Chủ cửa hàng phải đối chiếu sao kê rồi mới xác nhận; ảnh chỉ là chứng từ hỗ trợ.</p>
        <fieldset disabled={busy} className="space-y-4">
          <div onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files[0]) }} className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4">
            <p className="mb-2 text-sm font-medium text-slate-700">Ảnh giao dịch <span className="text-rose-600">*</span></p>
            {preview ? <div className="space-y-2">
              <img src={preview} alt="Ảnh giao dịch đã chọn" className="mx-auto max-h-64 max-w-full rounded-lg object-contain" />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-slate-500"><span className="break-all">{file?.name}</span>
                <button type="button" onClick={() => { setFile(null); setPreview(''); setProofUrl('') }} className="inline-flex items-center gap-1 text-slate-700"><X size={14} />Bỏ ảnh</button></div>
            </div> : <p className="text-[13px] text-slate-500">Kéo thả ảnh vào đây, dán bằng Ctrl+V hoặc chọn ảnh. JPG, PNG, WebP · tối đa 5 MB.</p>}
            <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" aria-label="Chọn ảnh giao dịch" className="sr-only" onChange={event => { choose(event.target.files?.[0]); event.target.value = '' }} />
            <button type="button" onClick={() => picker.current?.click()} className="mt-3 inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm"><ImagePlus size={16} />{file ? 'Đổi ảnh' : 'Chọn ảnh'}</button>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1"><div className="flex items-center justify-between gap-2"><label htmlFor="bank-debt-amount" className="text-[13px] font-medium text-slate-700">Số tiền (đ) *</label><button type="button" onClick={() => { setAllocation(undefined); setAmount(String(outstanding)); setRetry(v => v + 1) }} className="text-[13px] font-medium text-emerald-700">Trả hết</button></div>
              <MoneyInput id="bank-debt-amount" value={amount} onChange={v => { setAmount(v); setAllocation(undefined) }} required className={field} /></div>
            <label className="space-y-1 text-[13px] font-medium text-slate-700" htmlFor="bank-debt-date">Ngày chuyển<DateInput id="bank-debt-date" value={date} max={todayVn()} onChange={event => setDate(event.target.value)} className={`${field} mt-1`} /></label>
            <label className="space-y-1 text-[13px] font-medium text-slate-700 sm:col-span-2" htmlFor="bank-debt-code">Mã giao dịch ngân hàng *<input id="bank-debt-code" required maxLength={150} value={code} onChange={event => setCode(event.target.value)} className={`${field} mt-1`} /></label>
          </div>
          {ready && allocation ? <AllocationBreakdown data={allocation} /> : amount && <p role="status" className="text-sm text-amber-800">{allocation === undefined ? debtAmountProblem(amount, outstanding) || 'Đang tính phân bổ…'
            : allocation && allocation.accountVersion !== expectedVersion
              ? <button type="button" className="underline" onClick={() => onConflict('Sổ nợ đã thay đổi. Kiểm tra lại trước khi thu.')}>Sổ nợ đã thay đổi. Tải lại</button>
              : <>Chưa kiểm tra được số tiền. <button type="button" className="underline" onClick={() => { setAllocation(undefined); setRetry(v => v + 1) }}>Thử lại</button></>}</p>}
          {pending.count > 0 && <p className="text-[13px] text-amber-800">Đang có {pending.count} phiếu chờ xác nhận ({formatVnd(pending.total)}). Kiểm tra để tránh ghi cùng một lần chuyển.{Number(amount) + pending.total > outstanding ? ' Cộng khoản này sẽ vượt dư nợ hiện tại.' : ''}</p>}
          <details><summary className="cursor-pointer text-sm font-medium text-slate-600">Thêm nội dung, ghi chú</summary><div className="mt-3 space-y-3">
            <label htmlFor="bank-debt-reference" className="block text-[13px] text-slate-700">Nội dung chuyển khoản<input id="bank-debt-reference" value={reference} maxLength={150} onChange={event => setReference(event.target.value)} className={`${field} mt-1`} /></label>
            <label htmlFor="bank-debt-note" className="block text-[13px] text-slate-700">Ghi chú<textarea id="bank-debt-note" value={note} maxLength={1000} onChange={event => setNote(event.target.value)} rows={3} className="mt-1 w-full rounded-lg border border-slate-200 p-3 text-sm" /></label>
          </div></details>
        </fieldset>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      </ModalLayout>
    </form>
  </Modal>
}
