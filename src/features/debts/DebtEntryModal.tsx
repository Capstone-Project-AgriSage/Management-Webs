import { canExtend, chargedInterest, entryPlanText } from '@/utils/creditPlans'
import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import { debtAmountProblem, dueDateProblem, latestDebtDay } from '@/utils/debtLimits'
import { describeError } from '@/api/client'
import PermissionAction from '@/components/auth/PermissionAction'
import { DueStateBadge, EntryFlags, OriginalDue } from './DebtSeasonBits'
import ConfirmModal from '@/components/ui/ConfirmModal'
import ExtensionReview from './ExtensionReview'
import type { DebtExtensionQuote } from '@/api/debtApi'
import { RolloverEntryModal } from './RolloverModals'
import { reducedOf } from './debtFigures'
import ModalLayout from '@/components/ui/ModalLayout'
import { useEffect, useState } from 'react'
import DetailModal from '@/components/ui/DetailModal'
import StatusBadge from '@/components/ui/StatusBadge'
import PromptModal, { type PromptField } from '@/components/ui/PromptModal'
import { debtApi, type DebtEntry, type DebtExtensionRequest, type DebtReasonCode } from '@/api/debtApi'
import { useToast } from '@/context/ToastContext'
import { formatVnd } from '@/utils/money'
import {
  DEBT_ACTION_LABEL,
  DEBT_REASON_CODE_LABEL,
  DEBT_REASON_CODES,
  ROLLOVER_REASON_CODES,
  roleLabel,
  debtStatusLabel,
  DEBT_SOURCE_LABEL,
  DEBT_TRANSACTION_LABEL,
  PAYMENT_METHOD_LABEL,
  PAYMENT_STATUS_LABEL,
  formatDay,
  formatDayTime,
  label,
  todayVn,
  useCanManage,
} from '@/utils/creditLabels'

type Action = 'dispute' | 'keep' | 'changeDueDate' | 'adjust' | 'waiveInterest' | 'reschedule' | 'cancel' | 'rejectExtension'

interface DebtEntryModalProps {
  entryId: string | null
  onClose: () => void
  onChanged: () => void
}

/** Required by the API for adjust, cancel and change of due date (one of the 7 codes); the note below is still needed. */
const REASON_CODE_FIELD: PromptField = {
  key: 'reasonCode',
  label: 'Mã lý do',
  type: 'select',
  required: true,
  options: DEBT_REASON_CODES.map((code) => ({ value: code, label: DEBT_REASON_CODE_LABEL[code] })),
  hint: 'Dùng cho báo cáo và lịch sử. Ghi chú bên dưới vẫn cần nhập.',
}
/** A reschedule is a hardship decision: the same four codes as a rollover. */
const HARDSHIP_CODE_FIELD: PromptField = {
  ...REASON_CODE_FIELD,
  options: ROLLOVER_REASON_CODES.map((code) => ({ value: code, label: DEBT_REASON_CODE_LABEL[code] })),
}
const codeOf = (v: Record<string, string>): DebtReasonCode => {
  if (!(DEBT_REASON_CODES as readonly string[]).includes(v.reasonCode)) throw new Error('Vui lòng chọn mã lý do.')
  return v.reasonCode as DebtReasonCode
}

const errorText = (err: unknown, fallback: string) => describeError(err, fallback)

// FLOW_3 §6: DISPUTE / KEEP / CHANGE_DUE_DATE (Operate), ADJUST / CANCEL (Manage). Posted rows are never edited.
export default function DebtEntryModal({ entryId, onClose, onChanged }: DebtEntryModalProps) {
  const { showToast } = useToast()
  const canManage = useCanManage(["DEBT.ADJUST", "DEBT.CANCEL"])
  const [entry, setEntry] = useState<DebtEntry | null>(null)
  const [action, setAction] = useState<Action | null>(null)
  const [review, setReview] = useState<{ quote: DebtExtensionQuote; values: Record<string, string> } | null>(null)
  const [busy, setBusy] = useState(false)
  const [rollingOver, setRollingOver] = useState(false)
  // The open request from the farmer to extend this debt, if any.
  const [extension, setExtension] = useState<DebtExtensionRequest | null>(null)

  const loadExtension = (id: string) =>
    debtApi.getExtensionRequests({ debtEntryId: id, status: 'PENDING' }).then((list) => setExtension(list[0] ?? null)).catch(() => setExtension(null))

  const load = async (id: string, silent = false) => {
    try {
      setEntry(await debtApi.getEntry(id))
      void loadExtension(id)
    } catch (err) {
      if (silent) return
      showToast(errorText(err, 'Không tải được khoản nợ'), 'error')
      onClose()
    }
  }

  useEffect(() => {
    if (entryId) {
      setEntry(null)
      load(entryId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId])

  useAutoRefresh(() => (entryId && entry && !busy ? load(entryId, true) : undefined))

  const closed = entry ? ['PAID', 'CANCELLED'].includes(entry.status) : true
  const interestOwed = (entry?.interest?.interestOutstanding ?? 0) + (entry?.interest?.overdueInterestOutstanding ?? 0)
  const disputed = entry?.status === 'DISPUTED'

  const specs: Record<Action, { title: string; description?: string; fields: PromptField[]; submitLabel: string; danger?: boolean; run: (v: Record<string, string>) => Promise<DebtEntry> }> | null = entry
    ? {
      dispute: {
        title: 'Ghi nhận khiếu nại',
        description: 'Khoản nợ chuyển sang "Đang khiếu nại"; khách vẫn trả được. Giải quyết bằng Giữ nguyên, Điều chỉnh hoặc Hủy.',
        fields: [{ key: 'reason', label: 'Nội dung khiếu nại', type: 'textarea', required: true }],
        submitLabel: 'Ghi nhận',
        run: (v) => debtApi.dispute(entry.id, v.reason.trim()),
      },
      keep: {
        title: 'Giữ nguyên khoản nợ',
        description: 'Kết thúc khiếu nại, giữ nguyên số tiền.',
        fields: [{ key: 'reason', label: 'Lý do', type: 'textarea', required: true }],
        submitLabel: 'Giữ nguyên',
        run: (v) => debtApi.keep(entry.id, v.reason.trim()),
      },
      changeDueDate: {
        title: 'Đổi hạn trả',
        fields: [
          REASON_CODE_FIELD,
          { key: 'chargeInterest', label: 'Nếu kéo dài hạn trả', type: 'select', required: true, options: [
            { value: 'false', label: 'Không tính lãi phần kéo dài' },
            { value: 'true', label: 'Theo lãi suất đã thỏa thuận' },
          ], hint: 'Lãi đã phát sinh vẫn giữ nguyên. Đổi sang hạn sớm hơn không áp dụng lựa chọn này.' },
          { key: 'newDueDate', label: 'Hạn trả mới', type: 'date', required: true, min: todayVn(), max: latestDebtDay(), check: dueDateProblem, hint: 'Từ hôm nay đến tối đa 3 năm.' },
          { key: 'reason', label: 'Lý do', type: 'textarea', required: true },
        ],
        submitLabel: 'Đổi hạn',
        run: (v) => debtApi.changeDueDate(entry.id, v.newDueDate, v.reason.trim(), codeOf(v), review!.quote),
      },
      adjust: {
        title: 'Điều chỉnh giảm nợ',
        description: `Nhập số tiền cần GIẢM (tối đa ${formatVnd(entry.outstandingAmount)}). Muốn tăng nợ thì tạo khoản nợ thủ công.`,
        fields: [
          REASON_CODE_FIELD,
          { key: 'amount', label: 'Số tiền giảm (đ)', type: 'money', required: true, min: '1', max: String(entry.outstandingAmount), check: (v) => debtAmountProblem(v, entry.outstandingAmount) },
          { key: 'reason', label: 'Lý do', type: 'textarea', required: true },
        ],
        submitLabel: 'Điều chỉnh',
        run: (v) => {
          const amount = Number(v.amount)
          if (!(amount > 0) || amount > entry.outstandingAmount) return Promise.reject(new Error(`Số tiền phải trong khoảng 1 – ${formatVnd(entry.outstandingAmount)}`))
          return debtApi.adjust(entry.id, amount, v.reason.trim(), codeOf(v))
        },
      },
      waiveInterest: {
        title: 'Miễn hoặc giảm lãi',
        description: `Chỉ giảm tiền lãi, không giảm tiền hàng. Khoản này còn ${formatVnd(interestOwed)} tiền lãi (cả lãi trả trễ).`,
        fields: [
          REASON_CODE_FIELD,
          { key: 'amount', label: 'Số tiền lãi miễn (đ)', type: 'money', required: true, min: '1', max: String(interestOwed), check: (v) => debtAmountProblem(v, interestOwed) },
          { key: 'reason', label: 'Lý do', type: 'textarea', required: true },
        ],
        submitLabel: 'Miễn lãi',
        run: (v) => {
          const amount = Number(v.amount)
          if (!(amount > 0) || amount > interestOwed) return Promise.reject(new Error(`Số tiền phải trong khoảng 1 – ${formatVnd(interestOwed)}`))
          return debtApi.waiveInterest(entry.id, amount, v.reason.trim(), codeOf(v))
        },
      },
      reschedule: {
        title: 'Giãn lịch trả góp',
        description: 'Lùi tất cả các kỳ chưa trả của lần mua này cùng một số tháng. Dùng khi khách gặp khó khăn.',
        fields: [
          HARDSHIP_CODE_FIELD,
          { key: 'months', label: 'Lùi thêm', type: 'select', required: true, options: [1, 2, 3].map((n) => ({ value: String(n), label: `${n} tháng` })) },
          { key: 'chargeInterest', label: 'Lãi cho phần kéo dài', type: 'select', required: true, options: [
            { value: 'false', label: 'Không tính lãi phần kéo dài' },
            { value: 'true', label: 'Tính lãi như trong hạn' },
          ] },
          { key: 'reason', label: 'Lý do', type: 'textarea', required: true },
        ],
        submitLabel: 'Giãn lịch',
        run: (v) => debtApi.reschedule(entry.id, { review: review!.quote, months: Number(v.months), chargeInterest: v.chargeInterest === 'true', reason: v.reason.trim(), reasonCode: codeOf(v) }),
      },
      rejectExtension: {
        title: 'Từ chối yêu cầu gia hạn',
        description: 'Khách sẽ nhận thông báo kèm lý do dưới đây. Hạn trả của khoản nợ không đổi.',
        fields: [{ key: 'reason', label: 'Lý do từ chối (khách đọc được)', type: 'textarea', required: true }],
        submitLabel: 'Từ chối',
        danger: true,
        run: async (v) => {
          if (!extension) throw new Error('Yêu cầu này đã được trả lời.')
          await debtApi.rejectExtension(extension.id, v.reason.trim())
          return debtApi.getEntry(entry.id)
        },
      },
      cancel: {
        title: 'Hủy khoản nợ',
        description: `Ghi giảm toàn bộ ${formatVnd(entry.outstandingAmount)} còn lại và đóng khoản nợ. Không hoàn tác được.`,
        fields: [REASON_CODE_FIELD, { key: 'reason', label: 'Lý do', type: 'textarea', required: true }],
        submitLabel: 'Hủy khoản nợ',
        danger: true,
        run: (v) => debtApi.cancel(entry.id, v.reason.trim(), codeOf(v)),
      },
    }
    : null

  const submit = async (v: Record<string, string>) => {
    if (!action || !specs) return
    setBusy(true)
    try {
      if (entry && !review && (action === 'reschedule' || action === 'changeDueDate')) {
        const quote = await debtApi.previewExtension(entry.id, {
          chargeInterest: v.chargeInterest === 'true',
          ...(action === 'reschedule' ? { months: Number(v.months) } : { newDueDate: v.newDueDate }),
        })
        setReview({ quote, values: v })
        return
      }
      setEntry(await specs[action].run(v))
      setReview(null)
      void loadExtension(entryId ?? '')
      showToast('Đã cập nhật khoản nợ', 'success')
      setAction(null)
      onChanged()
    } catch (err) {
      setReview(null)
      showToast(errorText(err, 'Thao tác thất bại'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const btn = 'px-3 py-1.5 rounded-lg border text-sm font-medium'

  return (
    <DetailModal open={entryId !== null} onClose={onClose} widthClassName="max-w-2xl">
      {!entry ? (
        <ModalLayout bodyClassName="space-y-4">Đang tải...
        </ModalLayout>
      ) : (
        <ModalLayout header={<div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-bold text-slate-900">{entry.entryNumber}</span>
            <StatusBadge label={debtStatusLabel(entry)} />
            {entry.isOverdue && <span className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-0.5">Quá hạn {entry.overdueDays} ngày</span>}
          </div>
          <div className="text-sm text-slate-600">
            {entry.customer?.fullName ?? '--'} · {label(DEBT_SOURCE_LABEL, entry.sourceType)}
            {entry.orderNumber ? ` · đơn ${entry.orderNumber}` : ''}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
            {[
              ['Tiền hàng', formatVnd(entry.originalAmount)],
              ['Lãi', formatVnd(chargedInterest(entry))],
              ['Đã trả', formatVnd(entry.totalPaid)],
              ['Đã giảm', formatVnd(reducedOf(entry))],
              ['Còn nợ', formatVnd(entry.outstandingAmount)],
              ['Hạn trả', formatDay(entry.dueDate)],
            ].map(([t, val]) => (
              <div key={t} className="rounded-lg bg-slate-50 border border-slate-100 p-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t}</div>
                <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">{val}</div>
              </div>
            ))}
          </div>
          {/* A1: the four figures add up; returns, reductions and write-offs lower the balance without being payments. */}
          <p className="text-xs text-slate-500">Tiền hàng + Lãi = Đã trả + Đã giảm (trả hàng, giảm nợ, xóa nợ) + Còn nợ</p>
          {entry.interest?.planType && (
            <p className="text-xs text-slate-700">
              <strong>{entryPlanText(entry.interest)}</strong>
              {entry.interest.interestAmount > 0 && <> · lãi trong kỳ {formatVnd(entry.interest.interestAmount)}</>}
              {entry.interest.overdueInterestAmount > 0 && <> · <span className="text-rose-700">lãi trả trễ {formatVnd(entry.interest.overdueInterestAmount)}</span></>}
              {(entry.interest.upcomingInterest ?? 0) > 0 && <> · đến hạn khách trả {formatVnd(entry.outstandingAmount + (entry.interest.upcomingInterest ?? 0))} (gồm lãi chưa tới ngày tính)</>}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span><span className="text-slate-500">Vụ phát sinh: </span><strong className="text-slate-800">{entry.originSeason?.name ?? 'Ngoài vụ mùa'}</strong></span>
            <span><span className="text-slate-500">Vụ đang thu: </span><strong className="text-slate-800">{entry.collectionSeason?.name ?? 'Ngoài vụ mùa (thu theo kỳ hạn)'}</strong></span>
            <DueStateBadge state={entry.dueState} />
          </div>
          <OriginalDue originalDueDate={entry.originalDueDate} dueDate={entry.dueDate} />
          <EntryFlags entry={entry} />
          {entry.prepaymentAppliedAmount > 0 && (
            <p className="text-xs text-slate-500">
              Giá trị giao {formatVnd(entry.fulfillmentValue)}, đã trừ tiền trả trước {formatVnd(entry.prepaymentAppliedAmount)}.
            </p>
          )}
        </div>} bodyClassName="space-y-4">
          {entry.sourceType === 'MANUAL_ADJUSTMENT' && <section className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm">
            <p className="font-semibold">{entry.isOpeningDebt ? 'Nợ cũ chuyển sang' : 'Khoản ghi nợ thủ công'}</p>
            <p>Ngày phát sinh: {entry.incurredOn ? formatDay(entry.incurredOn) : 'Chưa được ghi nhận'}</p>
            <p>{entry.interestStartsOn ? `Tính lãi ${entry.manualMonthlyInterestRate ?? ''}%/tháng từ ${formatDay(entry.interestStartsOn)}; không cộng lãi quá hạn.` : 'Không tính lãi'}</p>
            {entry.proofFileUrl && <a href={entry.proofFileUrl} target="_blank" rel="noreferrer" className="block text-emerald-700 underline">Xem chứng từ<img src={entry.proofFileUrl} alt="Chứng từ ghi nợ" className="mt-2 max-h-48 rounded border object-contain" /></a>}
          </section>}
          {!closed && (
          <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap gap-2">
            {!disputed && (
              <PermissionAction codes={["DEBT.DISPUTE"]}><button type="button" className={`${btn} border-amber-300 text-amber-800 hover:bg-amber-50`} onClick={() => setAction('dispute')}>
                Khiếu nại
              </button></PermissionAction>
            )}
            {disputed && (
              <PermissionAction codes={["DEBT.KEEP"]}><button type="button" className={`${btn} border-slate-200 hover:bg-slate-50`} onClick={() => setAction('keep')}>
                Giữ nguyên
              </button></PermissionAction>
            )}
            {!disputed && entry.outstandingAmount > 0 && canExtend(entry.interest) && (
              <PermissionAction codes={["DEBT.ROLLOVER"]}><button type="button" className={`${btn} border-sky-300 text-sky-800 hover:bg-sky-50`} onClick={() => setRollingOver(true)}>
                Gia hạn bằng chuyển vụ
              </button></PermissionAction>
            )}
            <PermissionAction codes={["DEBT.DUE_DATE"]}><button type="button" className={`${btn} border-slate-200 hover:bg-slate-50`} onClick={() => setAction('changeDueDate')}>
              Đổi hạn trả
            </button></PermissionAction>
            {canManage && (
              <>
                <PermissionAction codes={["DEBT.ADJUST"]}><button type="button" className={`${btn} border-slate-200 hover:bg-slate-50`} onClick={() => setAction('adjust')}>
                  Điều chỉnh giảm
                </button></PermissionAction>
                {interestOwed > 0 && <PermissionAction codes={["DEBT.ADJUST"]}><button type="button" className={`${btn} border-slate-200 hover:bg-slate-50`} onClick={() => setAction('waiveInterest')}>
                  Miễn/giảm lãi
                </button></PermissionAction>}
                {!disputed && entry.interest?.planType === 'INSTALLMENTS' && <PermissionAction codes={["DEBT.DUE_DATE"]}><button type="button" className={`${btn} border-sky-300 text-sky-800 hover:bg-sky-50`} onClick={() => setAction('reschedule')}>
                  Giãn lịch trả góp
                </button></PermissionAction>}
                <PermissionAction codes={["DEBT.CANCEL"]}><button type="button" className={`${btn} border-rose-300 text-rose-700 hover:bg-rose-50`} onClick={() => setAction('cancel')}>
                  Hủy khoản nợ
                </button></PermissionAction>
              </>
            )}
            {!canManage && <p className="basis-full text-xs text-slate-500">Giảm hoặc hủy khoản nợ do Chủ cửa hàng thực hiện.</p>}
          </div>
        )}{disputed && (() => {
          // The farmer's own words are the newest DISPUTE in the history; the store reads them before it answers.
          const dispute = [...entry.actions].reverse().find((a) => a.actionType === 'DISPUTE')
          return (
            <div className="px-5 py-3 border-b border-amber-300 bg-amber-50 space-y-1.5" role="status">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm text-amber-950">Khách khiếu nại khoản nợ này</strong>
                {dispute && <span className="text-xs text-amber-900">{formatDayTime(dispute.createdAt)}</span>}
              </div>
              <p className="text-sm text-slate-900">{dispute?.reason ?? 'Khoản nợ đang ở trạng thái khiếu nại.'}</p>
              <p className="text-xs text-slate-600">
                Xem lại phiếu giao rồi chọn <strong>Giữ nguyên</strong> (số nợ đúng) hoặc <strong>Điều chỉnh giảm</strong> (do Chủ cửa hàng). Trong lúc chờ, máy ngừng nhắc nợ khoản này.
              </p>
            </div>
          )
        })()}{extension && (
          <div className="px-5 py-3 border-b border-sky-200 bg-sky-50 space-y-2" role="status">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm text-sky-900">Khách xin gia hạn khoản nợ này</strong>
              <span className="text-xs text-sky-800">{formatDayTime(extension.requestedAt)}</span>
            </div>
            <p className="text-sm text-slate-800">
              <span className="font-medium">{label(DEBT_REASON_CODE_LABEL, extension.reasonCode)}</span>: {extension.note}
            </p>
            <p className="text-xs text-slate-600">
              Đồng ý thì bấm <strong>Gia hạn</strong> (dời sang vụ sau); chưa đồng ý thì từ chối kèm lý do. Khách được báo lại ngay.
            </p>
            <PermissionAction codes={["DEBT.ROLLOVER"]}><button type="button" className={`${btn} border-rose-300 text-rose-700 hover:bg-rose-50`} onClick={() => setAction('rejectExtension')}>
              Từ chối yêu cầu
            </button></PermissionAction>
          </div>
        )}<div className="p-5 space-y-5">
            {entry.order?.items && entry.order.items.length > 0 && (
              <section>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Sản phẩm của đơn {entry.order.orderNumber}</h4>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                  {entry.order.items.map((i) => (
                    <li key={i.id} className="px-3 py-2 flex justify-between gap-3">
                      <span>
                        {i.productName} <span className="text-slate-500">({i.packagingName}) × {i.quantity}</span>
                      </span>
                      <span className="tabular-nums">{formatVnd(i.lineTotalAmount)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {entry.actions.length > 0 && (
              <section>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Lịch sử xử lý và hạn trả</h4>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                  {entry.actions.map((a) => (
                    <li key={a.id} className="px-3 py-2">
                      <div className="flex justify-between gap-3">
                        <span className="font-medium">
                          {a.actionType === 'CHANGE_DUE_DATE' && a.newDueDate && a.oldDueDate && a.newDueDate > a.oldDueDate
                            ? 'Gia hạn trả nợ' : label(DEBT_ACTION_LABEL, a.actionType)}
                          {a.adjustmentAmount != null && ` · ${formatVnd(Math.abs(a.adjustmentAmount))}`}
                          {a.newDueDate && ` · ${formatDay(a.oldDueDate)} → ${formatDay(a.newDueDate)}`}
                        </span>
                        <span className="text-xs text-slate-500 shrink-0">{formatDayTime(a.createdAt)}</span>
                      </div>
                      {(a.reasonCode || a.isPrePolicy) && (
                        <div className="mt-0.5 text-xs text-slate-600">
                          {a.reasonCode ? <>Lý do: <strong>{label(DEBT_REASON_CODE_LABEL, a.reasonCode)}</strong></> : <span className="italic text-slate-500">Trước khi áp dụng chính sách</span>}
                        </div>
                      )}
                      {a.actorName && <div className="text-xs text-slate-500 mt-0.5">{a.actorName}{a.actorRole ? ` · ${roleLabel(a.actorRole)}` : ''}</div>}
                      {a.reason && <div className="text-xs text-slate-500 mt-0.5">{a.reason}</div>}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Sổ cái khoản nợ</h4>
              {entry.transactions.length === 0 ? (
                <p className="text-sm text-slate-500">Chưa có bút toán.</p>
              ) : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                  {entry.transactions.map((t) => (
                    <li key={t.id} className="px-3 py-2 flex justify-between gap-3">
                      <div>
                        <div className="font-medium">{label(DEBT_TRANSACTION_LABEL, t.transactionType)}</div>
                        <div className="text-xs text-slate-500">{formatDayTime(t.occurredAt)}{t.note ? ` · ${t.note}` : ''}</div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className={t.amountDelta < 0 ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
                          {t.amountDelta > 0 ? '+' : ''}
                          {formatVnd(t.amountDelta)}
                        </div>
                        <div className="text-xs text-slate-500">dư nợ {formatVnd(t.balanceAfter)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {entry.payments.length > 0 && (
              <section>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">Thanh toán đã trừ vào khoản này</h4>
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                  {entry.payments.map((p) => (
                    <li key={p.id} className="px-3 py-2 flex justify-between gap-3">
                      <span>
                        <span className="font-mono">{p.paymentNumber}</span> · {label(PAYMENT_METHOD_LABEL, p.paymentMethod)}
                      </span>
                      <span className="text-right">
                        <span className="tabular-nums">{formatVnd(p.amount)}</span>
                        <span className="text-xs text-slate-500"> · {label(PAYMENT_STATUS_LABEL, p.status)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </ModalLayout>
      )}

      {rollingOver && entry && (
        <PermissionAction codes={["DEBT.ROLLOVER"]}><RolloverEntryModal entry={entry} onClose={() => setRollingOver(false)} onDone={updated => { setEntry(updated); setRollingOver(false); void loadExtension(updated.id); onChanged() }} /></PermissionAction>
      )}

      {action && specs && (
        <PermissionAction codes={[({ dispute: 'DEBT.DISPUTE', keep: 'DEBT.KEEP', changeDueDate: 'DEBT.DUE_DATE', adjust: 'DEBT.ADJUST', waiveInterest: 'DEBT.ADJUST', reschedule: 'DEBT.DUE_DATE', cancel: 'DEBT.CANCEL', rejectExtension: 'DEBT.ROLLOVER' })[action]]}><PromptModal
          open
          loading={busy}
          title={specs[action].title}
          description={specs[action].description}
          fields={specs[action].fields}
          submitLabel={action === 'changeDueDate' || action === 'reschedule' ? 'Xem trước' : specs[action].submitLabel}
          danger={specs[action].danger}
          onClose={() => { setAction(null); setReview(null) }}
          onSubmit={submit}
        /></PermissionAction>
      )}
      {action && specs && review && <ConfirmModal open busy={busy} title={specs[action].title}
        message={review.values.reason} confirmLabel={specs[action].submitLabel}
        onClose={() => setReview(null)} onConfirm={() => void submit(review.values)}>
        <ExtensionReview quote={review.quote} />
      </ConfirmModal>}
    </DetailModal>
  )
}
