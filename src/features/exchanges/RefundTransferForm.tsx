import { useRef, useState } from 'react'
import { AlertCircle, Building2, Check, Copy, UploadCloud } from 'lucide-react'
import type { RefundBank } from '@/api/exchangesApi'
import { formatVnd } from '@/utils/money'
import { exchangeField } from './exchangeStyles'

function CopyText({ value, label }: { value: string; label: string }) {
 const [copied, setCopied] = useState(false)
 const [failed, setFailed] = useState(false)
 return <span className="inline-flex items-center gap-2">
  <button type="button" aria-label={`Sao chép ${label}`} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100" onClick={async () => {
   try { await navigator.clipboard.writeText(value); setCopied(true); setFailed(false) } catch { setFailed(true) }
  }}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? 'Đã sao chép' : 'Sao chép'}</button>
  {failed && <span className="text-xs text-rose-700">Không sao chép được, vui lòng chọn nội dung để chép.</span>}
 </span>
}

export default function RefundTransferForm({ amount, bank, proof, uploading, busy, reference, onReference, onUpload, uploadError }: {
 amount: number; bank: RefundBank | null; proof: { url: string; name: string } | null
 uploading: boolean; busy: boolean; reference: string; onReference: (value: string) => void
 onUpload: (file: File | undefined) => void; uploadError: string
}) {
 const fileInput = useRef<HTMLInputElement>(null)
 const [dragging, setDragging] = useState(false)
 const disabled = busy || uploading
 return <div className="space-y-5 text-sm">
  <p className="text-slate-500">Hoàn tiền cho khách qua chuyển khoản</p>
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-100 bg-emerald-50 p-4">
   <div><p className="text-xs text-slate-500">Số tiền cần hoàn</p><p className="mt-1 text-2xl font-bold text-emerald-700">{formatVnd(amount)}</p></div>
   <CopyText label="số tiền" value={String(amount)} />
  </div>
  <section className="space-y-3" aria-label="Thông tin tài khoản nhận tiền">
   <h4 className="flex items-center justify-between font-semibold text-slate-900">Thông tin tài khoản nhận tiền<Building2 size={18} className="text-slate-400" /></h4>
   {bank ? <div className="rounded-xl border border-slate-200 p-4">
    <div className="flex items-center gap-3 border-b border-slate-100 pb-3"><span className="rounded-lg bg-emerald-100 p-2.5 text-emerald-700"><Building2 size={20} /></span><p className="font-semibold text-slate-900">{bank.bankName}</p></div>
    <dl className="mt-3 grid gap-4 sm:grid-cols-2">{[['Số tài khoản', bank.accountNumber], ['Chủ tài khoản', bank.accountHolder]].map(([label, value]) => <div key={label}><dt className="mb-1 text-xs text-slate-500">{label}</dt><dd className="flex flex-wrap items-center gap-1 font-semibold text-slate-900"><span className="break-all">{value}</span><CopyText label={label.toLowerCase()} value={value} /></dd></div>)}</dl>
   </div> : <p className="text-amber-800">Chưa có thông tin tài khoản nhận tiền.</p>}
  </section>
  <section className="space-y-3 border-t border-slate-100 pt-4">
   <h4 className="font-semibold text-slate-900">Thông tin giao dịch hoàn tiền</h4>
   <div><p className="mb-2 font-medium">Ảnh xác nhận chuyển khoản <span className="text-rose-600">*</span></p>
    <input ref={fileInput} type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" aria-label="Ảnh chuyển khoản" disabled={disabled} onChange={event => { onUpload(event.target.files?.[0]); event.target.value = '' }} />
    <button type="button" disabled={disabled} onClick={() => fileInput.current?.click()} onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); if (!disabled) onUpload(event.dataTransfer.files[0]) }}
     className={`flex min-h-36 w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-5 transition disabled:cursor-wait disabled:opacity-60 ${dragging ? 'border-emerald-600 bg-emerald-50' : 'border-slate-300 bg-slate-50/50 hover:border-emerald-500 hover:bg-emerald-50/50'}`}>
     <UploadCloud size={28} className="text-emerald-600" /><span className="font-semibold text-emerald-700">{uploading ? 'Đang tải ảnh...' : proof ? 'Đổi ảnh chuyển khoản' : 'Nhấn để tải ảnh hoặc kéo thả vào đây'}</span><span className="text-xs text-slate-500">JPG, PNG, WebP · Tối đa 5 MB</span>
    </button>
    {proof && <div className="mt-3 flex items-center gap-3 rounded-lg border border-emerald-100 bg-emerald-50 p-3"><img src={proof.url} alt="Ảnh xác nhận chuyển khoản đã tải" className="h-16 w-20 rounded-md object-contain" /><p className="min-w-0 break-all text-emerald-800">Đã đính kèm: {proof.name}</p></div>}
    {uploadError && <p role="alert" className="mt-2 text-rose-700">{uploadError}</p>}
   </div>
   <label className="block space-y-1.5 font-medium">Mã giao dịch chuyển khoản <span className="text-rose-600">*</span><input aria-label="Mã giao dịch chuyển khoản" className={exchangeField} maxLength={200} placeholder="Nhập mã giao dịch từ ngân hàng" disabled={disabled} value={reference} onChange={event => onReference(event.target.value)} /></label>
   <p className="text-xs text-slate-500">Mã tham chiếu trên biên lai chuyển khoản.</p>
  </section>
  <div className="flex gap-2 rounded-xl border border-amber-100 bg-amber-50 p-3 text-amber-900"><AlertCircle size={18} className="mt-0.5 shrink-0" /><p><strong className="block font-medium">Lưu ý trước khi xác nhận</strong>Kiểm tra đúng tài khoản và số tiền. Chỉ xác nhận sau khi đã chuyển khoản thành công cho khách hàng.</p></div>
  <p className="text-xs text-slate-500">Giao dịch được lưu vào lịch sử hoàn tiền.</p>
 </div>
}
