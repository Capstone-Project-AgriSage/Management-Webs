import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, FilePlus2, ImagePlus, Percent, ShieldCheck, Trash2 } from 'lucide-react'
import ModalFrame from '@/components/ui/ModalFrame'
import './manualDebt.css'
import ModalLayout from '@/components/ui/ModalLayout'
import DateInput from '@/components/ui/DateInput'
import MoneyInput from '@/components/ui/MoneyInput'
import Select from '@/components/ui/Select'
import { debtApi } from '@/api/debtApi'
import type { CropSeason } from '@/api/cropSeasonsApi'
import { formatDay, todayVn } from '@/utils/creditLabels'
import { formatVnd } from '@/utils/money'
import { debtAmountProblem, latestDebtDay } from '@/utils/debtLimits'
import { describeError } from '@/api/client'
import { useDetailBusy } from '@/hooks/useDetailBusy'

const field = 'manual-debt-input h-10 w-full rounded-lg border border-slate-200 px-3 text-sm'

export default function ManualDebtModal({ farmerProfileId, customerName, outstanding, availableCredit, seasons, onClose, onRecorded }: {
  farmerProfileId: string; customerName: string; outstanding: number; availableCredit?: number
  seasons: CropSeason[]; onClose: () => void; onRecorded: () => void
}) {
  const [amount, setAmount] = useState('')
  const [seasonId, setSeasonId] = useState('')
  const [due, setDue] = useState('')
  const [incurred, setIncurred] = useState(todayVn())
  const [opening, setOpening] = useState(true)
  const [interest, setInterest] = useState(false)
  const [starts, setStarts] = useState('')
  const [rate, setRate] = useState('')
  const [reason, setReason] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [proofUrl, setProofUrl] = useState('')
  const [review, setReview] = useState(false)
  const [reviewBalance, setReviewBalance] = useState(outstanding)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  useDetailBusy(busy)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const season = seasons.find(s => s.id === seasonId)
  const extra = Number(amount) || 0
  const exceeds = availableCredit !== undefined && extra > availableCredit
  const problem = (!amount ? 'Nhập số tiền ghi nợ.' : debtAmountProblem(amount))
    || (!incurred || incurred > todayVn() ? 'Ngày phát sinh phải hợp lệ và không sau hôm nay.' : '')
    || (!due || due < incurred || due > latestDebtDay() ? 'Hạn trả phải từ ngày phát sinh đến tối đa 3 năm sau hôm nay.' : '')
    || (!reason.trim() ? 'Nhập lý do ghi nợ.' : '')
    || (opening && !file ? 'Nợ cũ chuyển sang bắt buộc có ảnh chứng từ.' : '')
    || (interest && (!starts || starts < incurred || starts > due) ? 'Ngày tính lãi phải từ ngày phát sinh đến hạn trả.' : '')
    || (interest && (!Number(rate) || Number(rate) > 1.64 || Number(rate) < 0 || !/^\d+(?:\.\d{1,2})?$/.test(rate)) ? 'Nhập lãi suất lớn hơn 0, tối đa 1,64%/tháng, tối đa 2 số thập phân.' : '')

  const submit = async () => {
    if (submitting.current) return
    if (problem) { setError(problem); return }
    if (!review) { setError(''); setReviewBalance(outstanding); setReview(true); return }
    if (reviewBalance !== outstanding) { setReview(false); setError('Dư nợ vừa thay đổi. Vui lòng xem lại trước khi xác nhận.'); return }
    submitting.current = true; setBusy(true); setError('')
    try {
      const url = file ? proofUrl || (await debtApi.uploadManualProof(file)).url : undefined
      if (url) setProofUrl(url)
      await debtApi.createManualEntry(farmerProfileId, {
        amount: extra, dueDate: due, reason: reason.trim(), cropSeasonId: seasonId || undefined,
        incurredOn: incurred, isOpeningDebt: opening, proofFileUrl: url, chargeInterest: interest,
        interestStartsOn: interest ? starts : undefined, monthlyInterestRate: interest ? Number(rate) : 0, expectedBalance: reviewBalance,
      })
      onRecorded()
    } catch (err) { setError(describeError(err, 'Không ghi được khoản nợ.')); setReview(false) }
    finally { submitting.current = false; setBusy(false) }
  }

  const title = `${review ? 'Xem lại khoản nợ' : 'Ghi nợ thủ công'} — ${customerName}`
  const evidence = <div className="manual-debt-evidence">
    <div className="manual-debt-label">Ảnh chứng từ {opening ? <span>*</span> : <small>Không bắt buộc</small>}</div>
    {preview ? <div className="manual-debt-file">
      <img src={preview} alt="Ảnh chứng từ khoản nợ" />
      <div><strong>{file?.name}</strong><p>{file ? `${(file.size / 1024).toFixed(0)} KB · Đã sẵn sàng đính kèm` : 'Chứng từ đính kèm'}</p></div>
      {!review && <button type="button" aria-label="Bỏ ảnh" title="Bỏ ảnh" onClick={() => { setFile(null); setPreview(''); setProofUrl('') }}><Trash2 size={17} /></button>}
    </div> : <label className="manual-debt-upload">
      <input className="sr-only" type="file" aria-label="Ảnh chứng từ" accept="image/jpeg,image/png,image/webp" onChange={e => {
        const next = e.target.files?.[0]; e.target.value = ''
        if (!next) return
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(next.type) || next.size === 0 || next.size > 5 * 1024 * 1024) { setError('Chọn ảnh JPG, PNG hoặc WebP, tối đa 5 MB.'); return }
        setFile(next); setPreview(URL.createObjectURL(next)); setProofUrl(''); setError('')
      }} />
      <span className="manual-debt-upload-icon"><ImagePlus size={22} /></span>
      <span><strong>Chọn ảnh chứng từ</strong><small>Sổ tay hoặc giấy nợ có chữ ký</small></span>
      <span className="manual-debt-upload-action">Chọn ảnh</span>
    </label>}
    <p className="manual-debt-hint">JPG, PNG hoặc WebP · Tối đa 5 MB</p>
  </div>

  return <ModalFrame open onClose={onClose} busy={busy} panelClassName="manual-debt-modal" title={title}>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <ModalLayout bodyClassName="manual-debt-body" header={<div className="manual-debt-heading">
        <span className="manual-debt-heading-icon">{review ? <ShieldCheck size={23} /> : <FilePlus2 size={23} />}</span>
        <div><h2>{review ? 'Xem lại khoản nợ' : 'Ghi nợ thủ công'}</h2><p>Khách hàng <span>·</span> <strong>{customerName}</strong></p></div>
      </div>} footer={<div className="manual-debt-footer">
        <div className="manual-debt-step"><span className={review ? 'is-complete' : 'is-current'}>{review ? <Check size={12} /> : '1'}</span><span>Nhập thông tin</span><i /><span className={review ? 'is-current' : ''}>2</span><span>Xác nhận</span></div>
        <div className="manual-debt-buttons">
          <button type="button" disabled={busy} className="manual-debt-secondary" onClick={review ? () => setReview(false) : onClose}>{review ? 'Quay lại chỉnh sửa' : 'Hủy'}</button>
          <button type="submit" disabled={busy} className="manual-debt-primary bg-emerald-600">{busy ? 'Đang ghi...' : review ? 'Xác nhận ghi nợ' : 'Xem lại'}{!busy && (review ? <Check size={16} /> : <ArrowRight size={16} />)}</button>
        </div>
      </div>}>
        <div className="manual-debt-balance" aria-live="polite">
          <div><span>Dư nợ hiện tại</span><strong>{formatVnd(outstanding)}</strong></div>
          <span className="manual-debt-balance-arrow"><ArrowRight size={19} /></span>
          <div className="manual-debt-balance-after"><span>Sau khi ghi nợ</span><strong>{formatVnd(outstanding + extra)}</strong></div>
        </div>
        {interest && <p className="manual-debt-hint">Dư nợ dự kiến chưa bao gồm lãi tính theo ngày bắt đầu đã chọn.</p>}
        {exceeds && <p role="alert" className="manual-debt-warning">Vượt hạn mức mua chịu còn lại {formatVnd(availableCredit!)}. Vượt thêm {formatVnd(extra - availableCredit!)}. Kiểm tra trước khi xác nhận.</p>}
        {review ? <>
          <div className="manual-debt-section-title">Thông tin đối chiếu</div>
          <dl className="manual-debt-review">
            {[
              ['Loại nợ', opening ? 'Nợ cũ chuyển sang' : 'Ghi thêm nợ'],
              ['Số tiền ghi thêm', formatVnd(extra)],
              ['Ngày phát sinh', formatDay(incurred)],
              ['Vụ mùa', season?.name ?? 'Không chọn vụ'],
              ['Hạn trả', formatDay(due)],
              ['Tính lãi', interest ? `${rate}%/tháng từ ${formatDay(starts)}. Không cộng lãi quá hạn.` : 'Không tính lãi'],
              ['Lý do', reason],
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          {file ? evidence : <p className="manual-debt-hint">Không đính kèm chứng từ.</p>}
          <p className="manual-debt-review-note"><ShieldCheck size={16} />Kiểm tra số tiền và chứng từ trước khi xác nhận ghi nợ.</p>
        </> : <>
          <div className="manual-debt-section-title">Thông tin khoản nợ</div>
          <div className="manual-debt-fields">
            <label className="manual-debt-field manual-debt-wide"><span>Loại nợ *</span><Select className={field} value={opening ? 'opening' : 'additional'} onChange={e => setOpening(e.target.value === 'opening')}><option value="opening">Nợ cũ chuyển sang</option><option value="additional">Ghi thêm nợ</option></Select></label>
            <label className="manual-debt-field manual-debt-amount"><span>Số tiền (đ) *</span><MoneyInput className={field} value={amount} onChange={setAmount} placeholder="0" /></label>
            <label className="manual-debt-field"><span>Ngày phát sinh nợ *</span><DateInput aria-label="Ngày phát sinh nợ" className={field} value={incurred} max={todayVn()} onChange={e => setIncurred(e.target.value)} /></label>
            <label className="manual-debt-field"><span>Vụ mùa</span><Select className={field} value={seasonId} onChange={e => { setSeasonId(e.target.value); setDue(seasons.find(s => s.id === e.target.value)?.paymentDueDate ?? '') }}><option value="">Không chọn vụ</option>{seasons.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></label>
            <label className="manual-debt-field"><span>Hạn trả *</span><DateInput aria-label="Hạn trả" className={field} value={due} min={incurred} max={latestDebtDay()} onChange={e => setDue(e.target.value)} /></label>
          </div>
          <div className={`manual-debt-interest ${interest ? 'is-enabled' : ''}`}>
            <label className="manual-debt-interest-toggle">
              <span className="manual-debt-interest-icon"><Percent size={18} /></span>
              <span><strong>Có tính lãi</strong><small>{interest ? 'Áp dụng lãi suất và ngày bắt đầu bên dưới' : 'Khoản nợ này không tính lãi'}</small></span>
              <span className="manual-debt-switch"><input type="checkbox" aria-label="Có tính lãi" checked={interest} onChange={e => setInterest(e.target.checked)} /><span /></span>
            </label>
            {interest && <div className="manual-debt-interest-fields manual-debt-fields">
              <label className="manual-debt-field"><span>Tính lãi từ ngày *</span><DateInput aria-label="Tính lãi từ ngày" className={field} value={starts} min={incurred} max={due} onChange={e => setStarts(e.target.value)} /></label>
              <label className="manual-debt-field"><span>Lãi suất (%/tháng) *</span><input className={field} type="number" min="0.01" max="1.64" step="0.01" value={rate} onChange={e => setRate(e.target.value)} placeholder="0,00" /></label>
              <p className="manual-debt-hint manual-debt-wide">Tính lãi tháng đến hạn trả, không cộng lãi quá hạn. Chọn ngày trong quá khứ sẽ tính cả lãi từ ngày đó.</p>
            </div>}
          </div>
          <div className="manual-debt-support">
          <label className="manual-debt-field"><span>Lý do *</span><textarea className={`${field} manual-debt-reason`} rows={2} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)} placeholder="Ví dụ: Chuyển số dư từ sổ nợ, đã đối chiếu với khách…" /></label>
          {evidence}
          </div>
        </>}
        {error && <p role="alert" className="manual-debt-error">{error}</p>}
      </ModalLayout>
    </form>
  </ModalFrame>
}
