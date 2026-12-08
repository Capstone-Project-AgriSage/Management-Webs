import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, CheckCircle2, ChevronRight, Download, FileSpreadsheet, Info, LoaderCircle } from 'lucide-react'
import { ApiError, describeError, saveBlob } from '@/api/client'
import { goodsReceiptsApi, type ReceiptImportPreview } from '@/api/goodsReceiptsApi'
import StatusBadge from '@/components/ui/StatusBadge'
import { vnDate } from '@/utils/date'
import PermissionAction from '@/components/auth/PermissionAction'
import { usePageHeader } from '@/context/PageHeaderContext'
import { usePermission } from '@/context/PermissionContext'
import { useToast } from '@/context/ToastContext'
import { useDetailBusy } from '@/hooks/useDetailBusy'
import { formatDate, formatQty } from '@/utils/units'
import { RECEIPTS_BASE, importColumnLabel, receiptApprovalReasonLabel, translateImportMessage } from './receiptLabels'
import ReceiptQualityView from './ReceiptQualityView'
import ReceiptImportDeliveryGuard from './ReceiptImportDeliveryGuard'

const MAX_BYTES = 2 * 1024 * 1024
const secondaryButton = 'inline-flex items-center justify-center gap-2 rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium text-on-surface hover:bg-surface-container-low disabled:opacity-50'
const cell = 'px-3 py-2'
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
const formatVnd = (value: number) => money.format(value) + ' đ'

interface RowIssue {
  rowNumber: number
  messages: string[]
}

function importProblem(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.status >= 500 && /unexpected error occurred/i.test(error.detail ?? '')) {
      return fallback + '. Vui lòng thử lại.' + (error.traceId ? ' Mã tra cứu: ' + error.traceId : '')
    }
    const messages = Object.values(error.errors ?? {}).flat()
    if (messages.length) return messages.map(translateImportMessage).join(' ')
    if (error.detail) return translateImportMessage(error.detail)
  }
  return describeError(error, fallback)
}

function confirmationIssues(error: unknown): RowIssue[] {
  if (!(error instanceof ApiError) || error.status !== 422) return []
  return Object.entries(error.errors ?? {}).flatMap(([key, messages]) => {
    const match = /^row (\d+)$/i.exec(key)
    return match ? [{ rowNumber: Number(match[1]), messages: messages.map(translateImportMessage) }] : []
  }).sort((a, b) => a.rowNumber - b.rowNumber)
}

function downloadIssues(issues: RowIssue[]) {
  const quote = (value: string) => {
    const safe = /^\s*[=+\-@]/.test(value) ? "'" + value : value
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const lines = issues.flatMap(({ rowNumber, messages }) => messages.map(message => rowNumber + ',' + quote(message)))
  const report = new Blob(['\uFEFFDòng Excel,Nội dung lỗi\r\n', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  saveBlob(report, 'bao-cao-loi-nhap-hang.csv')
}

export default function ReceiptImportPage() {
  const [params] = useSearchParams()
  const pinnedPlan = params.get('plan') ?? ''
  const pinnedReplacement = params.get('replacement') ?? ''
  return <ReceiptImportForm key={`${pinnedPlan}|${pinnedReplacement}`} pinnedPlan={pinnedPlan} pinnedReplacement={pinnedReplacement} />
}

function ReceiptImportForm({ pinnedPlan, pinnedReplacement }: { pinnedPlan: string; pinnedReplacement: string }) {
  const { showToast } = useToast()
  const { has } = usePermission()
  const canPreview = has('GOODS_RECEIPTS.PREVIEW_IMPORT')
  const navigate = useNavigate()
  const fileInput = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  // Freeze the key once submitted; network retries keep the same delivery identity.
  const importSessionKey = useRef<string | null>(null)
  const [deliveryOverride, setDeliveryOverride] = useState<string | undefined>()
  const [deliveryReferenceDirty, setDeliveryReferenceDirty] = useState(false)
  const [previewRevision, setPreviewRevision] = useState(0)
  const [confirmNewDelivery, setConfirmNewDelivery] = useState(false)
  const [newDeliveryReason, setNewDeliveryReason] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [fileProblem, setFileProblem] = useState('')
  const [checkingEnabled, setCheckingEnabled] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [creating, setCreating] = useState(false)
  useDetailBusy(creating)

  // The workbook owns the receipt header. A plan link only constrains the expected plan.
  const header = useMemo(() => ({ supplierId: '', purchasePlanId: pinnedPlan || undefined, replacementReturnId: pinnedReplacement || undefined,
    ...(deliveryOverride !== undefined ? { overrideDeliveryReference: true, supplierDeliveryReference: deliveryOverride } : {}),
  }), [pinnedPlan, pinnedReplacement, deliveryOverride])

  const check = useMemo(() => canPreview && checkingEnabled && file
    ? { header, file, previewRevision }
    : null, [canPreview, checkingEnabled, file, header, previewRevision])
  const [result, setResult] = useState<{
    check: NonNullable<typeof check>
    preview?: ReceiptImportPreview
    problem?: string
    issues?: RowIssue[]
  } | null>(null)

  useEffect(() => {
    if (!check) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const preview = await goodsReceiptsApi.previewImport(check.header, check.file, controller.signal)
        if (!controller.signal.aborted) setResult({ check, preview })
      } catch (error) {
        if (!controller.signal.aborted) setResult({ check, problem: importProblem(error, 'Không kiểm tra được file') })
      }
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [check])

  const current = check && result?.check === check ? result : null
  const preview = current?.preview
  const validating = check !== null && current === null
  const duplicateInvoice = preview?.duplicateInvoiceReceiptNumber
  const issues = current?.issues ?? preview?.rows.flatMap(row => row.errors.length ? [{
    rowNumber: row.rowNumber,
    messages: row.errors.map(error => importColumnLabel(error.column) + ': ' + translateImportMessage(error.message)),
  }] : []) ?? []
  const exceptionRows = preview?.rows.filter(row => row.errors.length === 0 && !!row.approvalReasons?.length) ?? []
  const invalidRows = new Set(issues.map(issue => issue.rowNumber))
  const needsApproval = exceptionRows.length > 0
  const hasQuality = !!preview?.rows.some(row => row.rejectedQuantity != null)
  const canSubmit = has('GOODS_RECEIPTS.UPDATE')
  const sendForApproval = needsApproval && canSubmit
  usePageHeader({ title: 'Nhập hàng từ Excel', subtitle: preview ? 'Kiểm tra thông tin trước khi tạo phiếu nhập hàng' : 'Tạo phiếu nhập hàng từ file Excel' })
  const allValid = !!preview && preview.rowCount > 0 && preview.validRowCount === preview.rowCount
    && issues.length === 0 && !duplicateInvoice && !current?.problem && !deliveryReferenceDirty
    && (!!preview.header?.supplierDeliveryReference?.trim() || (confirmNewDelivery && (!preview.similarContentReceipt || !!newDeliveryReason.trim())))

  function resetFile() {
    importSessionKey.current = null
    setDeliveryOverride(undefined)
    setDeliveryReferenceDirty(false)
    setConfirmNewDelivery(false)
    setNewDeliveryReason('')
    setFile(null)
    setCheckingEnabled(false)
    setResult(null)
    setFileProblem('')
    if (fileInput.current) fileInput.current.value = ''
  }

  const pickFile = (selected: File) => {
    resetFile()
    if (!selected.name.toLowerCase().endsWith('.xlsx')) {
      setFileProblem('Chỉ nhận file Excel .xlsx.')
    } else if (selected.size > MAX_BYTES) {
      setFileProblem('File vượt quá 2 MB.')
    } else if (selected.size === 0) {
      setFileProblem('File rỗng. Hãy chọn file Excel đã điền dữ liệu.')
    } else {
      setFile(selected)
      setCheckingEnabled(true)
    }
  }

  const downloadTemplate = async () => {
    setDownloading(true)
    try {
      const { blob, fileName } = pinnedReplacement ? await goodsReceiptsApi.downloadReplacementExcel(pinnedReplacement) : await goodsReceiptsApi.downloadTemplate(pinnedPlan ? { purchasePlanId: pinnedPlan } : undefined)
      saveBlob(blob, fileName ?? 'AgriSage-goods-receipt-template.xlsx')
    } catch (error) {
      showToast(describeError(error, 'Không tải được file mẫu'), 'error')
    } finally {
      setDownloading(false)
    }
  }

  const create = async () => {
    if (!allValid || !check || submitting.current) return
    submitting.current = true
    setCreating(true)
    importSessionKey.current ??= crypto.randomUUID()
    try {
      const receipt = await goodsReceiptsApi.importFile({
        ...check.header,
        ...preview?.header,
        idempotencyKey: importSessionKey.current,
        confirmNewDelivery,
        newDeliveryReason: newDeliveryReason.trim() || undefined,
      }, check.file)
      if (sendForApproval && receipt.status === 'DRAFT') {
        try {
          const submitted = await goodsReceiptsApi.submit(receipt.id)
          showToast(submitted.status === 'CONFIRMED'
            ? 'Đã xác nhận nhập kho phiếu ' + receipt.receiptNumber + '.'
            : 'Đã tạo phiếu ' + receipt.receiptNumber + ' và gửi chủ cửa hàng phê duyệt.', 'success')
        } catch (error) {
          showToast('Đã lưu phiếu nháp ' + receipt.receiptNumber + ', nhưng chưa gửi duyệt được. ' + describeError(error, 'Hãy gửi duyệt lại tại chi tiết phiếu.'), 'error')
        }
      } else {
        showToast(receipt.status === 'PENDING_APPROVAL' ? 'Phiếu ' + receipt.receiptNumber + ' đang chờ phê duyệt.'
          : receipt.status === 'CONFIRMED' ? 'Phiếu ' + receipt.receiptNumber + ' đã nhập kho.'
          : 'Đã tạo phiếu nháp ' + receipt.receiptNumber + '. Kiểm tra các dòng hàng rồi xác nhận hoặc gửi duyệt.', 'success')
      }
      navigate(RECEIPTS_BASE + '/' + receipt.id)
    } catch (error) {
      const problem = importProblem(error, 'Không tạo được phiếu từ file')
      const newIssues = confirmationIssues(error)
      if (error instanceof ApiError && [400, 404, 409, 422].includes(error.status)) {
        const refreshed = [400, 409].includes(error.status)
          ? await goodsReceiptsApi.previewImport(check.header, check.file).catch(() => preview) : preview
        setResult({ check, preview: refreshed, problem: newIssues.length ? 'Dữ liệu đã thay đổi. Hãy sửa các dòng bên dưới rồi chọn lại file.' : problem, issues: newIssues })
      } else {
        showToast(problem, 'error')
      }
    } finally {
      submitting.current = false
      setCreating(false)
    }
  }

  return (
    <div className={'receipt-import flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden text-on-surface' + (preview ? ' receipt-import-preview' : '')}>
      <div className="receipt-import-content min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
      <ol aria-label="Tiến trình nhập hàng" className="flex items-center justify-center gap-2 border-b border-outline-variant pb-3 text-xs sm:gap-4 sm:text-sm">
        {['Tải file', 'Kiểm tra dữ liệu', 'Tạo phiếu'].map((label, index) => {
          const activeStep = creating ? 2 : preview || validating ? 1 : 0
          return <li key={label} aria-current={activeStep === index ? 'step' : undefined}
            className="flex min-w-0 items-center gap-2 sm:gap-3">
            {index > 0 && <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-on-surface-variant" />}
            <span className={'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-base sm:h-8 sm:w-8 ' +
              (index <= activeStep ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-outline-variant text-on-surface-variant')}>
              {index < activeStep ? <Check size={16} aria-hidden="true" /> : index + 1}
            </span>
            <span className={activeStep === index ? 'font-semibold' : 'text-on-surface-variant'}>{label}</span>
          </li>
        })}
      </ol>
      {!preview && <section className="space-y-4" aria-label="Tải file Excel">
        <div role="group" aria-label="Vùng kéo thả file Excel" className="flex min-h-64 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-emerald-600/60 px-5 py-8 text-center sm:min-h-72"
          onDragOver={event => event.preventDefault()} onDrop={event => {
            event.preventDefault()
            const selected = event.dataTransfer.files[0]
            if (selected && canPreview && !creating && !validating) pickFile(selected)
          }}>
          <FileSpreadsheet size={32} aria-hidden="true" className="mb-1 text-emerald-600" />
          <p className="text-base font-semibold">Kéo thả file Excel vào đây</p>
          <p className="text-sm text-on-surface-variant">Hoặc chọn file từ máy tính</p>
          {canPreview && <>
            <input ref={fileInput} id="im-file" type="file" accept=".xlsx" className="hidden" aria-label="File Excel"
              onChange={event => {
                const selected = event.target.files?.[0]
                if (selected) pickFile(selected)
                event.target.value = ''
              }} />
            <button type="button" onClick={() => fileInput.current?.click()} disabled={creating || validating}
              className="rounded-lg bg-emerald-700 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
              {file ? 'Thay đổi file' : 'Chọn file Excel'}
            </button>
          </>}
          <p className="text-sm text-on-surface-variant">Hỗ trợ định dạng .xlsx. Có thể dùng lại file cho đợt giao mới; mỗi lần lập phiếu là một đợt nhận riêng.</p>
          {file && <p className="max-w-full break-all text-sm font-medium">{file.name} <span className="font-normal text-on-surface-variant">({Math.max(1, Math.round(file.size / 1024))} KB)</span></p>}
          {validating && <p role="status" className="flex items-center gap-2 text-sm text-on-surface-variant"><LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> Đang kiểm tra file…</p>}
          {!canPreview && <p role="status" className="text-sm text-on-surface-variant">Bạn chưa có quyền kiểm tra file nhập hàng.</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-on-surface-variant">Chưa có file nhập hàng?</p>
          <PermissionAction codes={['GOODS_RECEIPTS.READ']}>
            <button type="button" onClick={downloadTemplate} disabled={downloading || creating || validating}
              className="inline-flex items-center gap-2 font-medium text-emerald-600 hover:text-emerald-700 disabled:opacity-50">
              <Download size={16} aria-hidden="true" /> {downloading ? 'Đang tải…' : pinnedReplacement ? 'Tải mẫu giao bù' : pinnedPlan ? 'Tải mẫu theo kế hoạch' : 'Tải mẫu nhập đột xuất'}
            </button>
          </PermissionAction>
        </div>
        <p className="text-xs leading-relaxed text-on-surface-variant">Mẫu Excel gồm 4 sheet: Thông tin đơn hàng, Nhập hàng, Sản phẩm và Hướng dẫn. Điền ô vàng cho đợt giao hiện tại; mỗi lô ghi một dòng. Có thể sửa mã chứng từ ngay ở bước kiểm tra dữ liệu.</p>
      </section>}
      {(fileProblem || current?.problem || (duplicateInvoice && !preview?.duplicateDeliveryReceipt)) && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
        {fileProblem || current?.problem || ('Chứng từ giao hàng đã được sử dụng trên phiếu ' + duplicateInvoice + '. Cập nhật chứng từ của đợt mới bên dưới.')}
        {current?.problem && <span className="mt-1 block">Đối chiếu dữ liệu bên dưới. Có thể cập nhật chứng từ ngay trên màn hình; sửa Excel và chọn lại file nếu dòng hàng có lỗi.</span>}
      </p>}

      {preview && <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">Xem trước phiếu nhập</span>
            <StatusBadge size="xs" label="Nhập từ Excel" className="bg-slate-100 text-slate-600" />
            <span className="break-all text-xs text-on-surface-variant">{preview.fileName || file?.name}</span>
          </div>
          <PermissionAction codes={['GOODS_RECEIPTS.IMPORT']}>
            <button type="button" onClick={create} disabled={!allValid || creating}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50">
              {creating ? (sendForApproval ? 'Đang tạo và gửi duyệt…' : 'Đang tạo phiếu…') : sendForApproval ? 'Tạo phiếu và gửi duyệt' : 'Tạo phiếu nhập hàng'}
            </button>
          </PermissionAction>
        </div>
        <ReceiptImportDeliveryGuard key={String(preview.header?.supplierDeliveryReference) + ':' + previewRevision}
          preview={preview} busy={creating || validating} cancelUrl={pinnedPlan ? '/agent/inventory/planning?section=purchase-plans&plan=' + encodeURIComponent(pinnedPlan) : RECEIPTS_BASE}
          confirmed={confirmNewDelivery} reason={newDeliveryReason}
          onReferenceChange={setDeliveryReferenceDirty}
          onApplyReference={value => { importSessionKey.current = null; setDeliveryReferenceDirty(false); setDeliveryOverride(value); setConfirmNewDelivery(false); setNewDeliveryReason(''); setPreviewRevision(version => version + 1) }}
          onConfirm={value => { importSessionKey.current = null; setConfirmNewDelivery(value); setResult(previous => previous ? { ...previous, problem: undefined } : previous) }}
          onReason={value => { importSessionKey.current = null; setNewDeliveryReason(value); setResult(previous => previous ? { ...previous, problem: undefined } : previous) }} />
        <section className="space-y-3" aria-labelledby="import-header-title">
          <div className="flex items-center justify-between gap-3">
            <h2 id="import-header-title" className="text-sm font-semibold">Thông tin phiếu nhập</h2>
            <StatusBadge size="xs" label={preview.header?.replacementReturnId ? 'Nhập giao bù' : preview.header?.purchasePlanId ? 'Theo kế hoạch' : 'Nhập đột xuất'}
              className={preview.header?.purchasePlanId ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'} />
          </div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 text-sm shadow-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="mb-1 text-xs text-on-surface-variant">Nhà cung cấp</dt><dd className="font-medium">{preview.supplierName || '—'}</dd></div>
            <div><dt className="mb-1 text-xs text-on-surface-variant">Số hóa đơn</dt><dd className="break-words">{preview.header?.supplierInvoiceNumber || '—'}</dd></div>
              <div><dt className="mb-1 text-xs text-on-surface-variant">Kế hoạch nhập hàng</dt><dd className={preview.planNumber ? 'font-medium text-emerald-700' : ''}>{preview.planNumber || (preview.header?.replacementReturnId ? 'Giao bù theo yêu cầu gốc' : 'Nhập đột xuất')}</dd></div>
              {preview.header?.replacementReturnId && <><div><dt className="mb-1 text-xs text-on-surface-variant">Yêu cầu giao bù</dt><dd className="font-mono">{preview.replacementReturnNumber || '—'}</dd></div><div><dt className="mb-1 text-xs text-on-surface-variant">Phiếu nhập gốc</dt><dd className="font-mono">{preview.originalReceiptNumber || '—'}</dd></div></>}
            <div><dt className="mb-1 text-xs text-on-surface-variant">Ngày hóa đơn</dt><dd>{preview.header?.supplierInvoiceDate ? vnDate(preview.header.supplierInvoiceDate) : '—'}</dd></div>
            <div><dt className="mb-1 text-xs text-on-surface-variant">Thời gian nhận hàng</dt><dd>{preview.header?.receivedAt
              ? vnDate(preview.header.receivedAt) + ' ' + new Date(preview.header.receivedAt).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false })
              : 'Thời điểm tạo phiếu'}</dd></div>
            <div><dt className="mb-1 text-xs text-on-surface-variant">Mã chứng từ giao hàng</dt><dd className="break-words">{preview.header?.supplierDeliveryReference || '—'}</dd></div>
            {preview.header?.note && <div className="sm:col-span-2"><dt className="mb-1 text-xs text-on-surface-variant">Ghi chú</dt><dd className="whitespace-pre-wrap break-words">{preview.header.note}</dd></div>}
          </dl>
        </section>

        <section className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm" aria-labelledby="import-results-title">
          <h2 id="import-results-title" className="font-semibold">Kết quả kiểm tra dữ liệu</h2>
          <dl className="flex flex-wrap gap-x-5 gap-y-2">
            {[{ label: 'Tổng số dòng', value: preview.rowCount, color: '' },
              { label: 'Hợp lệ', value: preview.rowCount - issues.length, color: 'text-emerald-600' },
              { label: 'Có lỗi', value: issues.length, color: 'text-rose-600' }].map(item => <div key={item.label} className="flex items-center gap-2">
              <dt className="text-on-surface-variant">{item.label}</dt><dd className={'font-semibold tabular-nums ' + item.color}>{item.value}</dd>
            </div>)}
          </dl>
        </section>

        {hasQuality && issues.length === 0 && <ReceiptQualityView lines={preview.rows.map(row => ({
          id: String(row.rowNumber), productId: row.storeProductId || row.sku || String(row.rowNumber),
          productName: row.productName || row.sku || 'Không nhận diện được', sku: row.sku || '', packaging: row.packaging || 'quy cách',
          received: row.quantity ?? 0, rejected: row.rejectedQuantity ?? 0, lot: row.lotNumber, expiry: row.expiryDate,
          manufacture: row.manufactureDate, qualityNote: row.qualityNote, amount: row.lineTotalAmount ?? 0,
        }))} />}
        {(!hasQuality || issues.length > 0) && <section className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest shadow-sm" aria-labelledby="import-lines-title">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-3 py-3">
            <h2 id="import-lines-title" className="text-sm font-semibold">Danh sách hàng nhập ({preview.rowCount})</h2>
            {allValid && <span className="inline-flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 size={14} aria-hidden="true" /> Dữ liệu hợp lệ</span>}
          </div>
          <div className="overflow-auto" tabIndex={0} aria-label="Bảng xem trước phiếu nhập">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="sticky top-0 bg-surface-container-low text-xs text-on-surface-variant">
                <tr><th scope="col" className={cell + ' w-[30%] font-medium'}>Sản phẩm</th>
                  <th scope="col" className={cell + ' w-[23%] font-medium'}>Lô / Hạn dùng</th>
                  <th scope="col" className={cell + ' text-right font-medium'}>Số lượng nhập</th>
                  <th scope="col" className={cell + ' text-right font-medium'}>Đơn giá nhập</th><th scope="col" className={cell + ' text-right font-medium'}>Thành tiền</th></tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {preview.rows.map(row => <tr key={row.rowNumber} className={invalidRows.has(row.rowNumber) ? 'bg-rose-50/70 text-slate-900' : ''}>
                  <td className={cell + ' align-top'}>
                    <p className="font-semibold">{row.productName ?? row.sku ?? 'Không nhận diện được'}</p>
                    <p className="mt-1 text-xs text-on-surface-variant">{row.sku || '—'}</p>
                    {invalidRows.has(row.rowNumber) && <p className="mt-2 text-xs font-medium text-rose-700">Lỗi dữ liệu · Dòng Excel {row.rowNumber}</p>}
                    {!invalidRows.has(row.rowNumber) && !!row.approvalReasons?.length && <p className="mt-2 text-xs text-amber-700">{row.approvalReasons.map(receiptApprovalReasonLabel).join(' · ')}</p>}
                  </td>
                  <td className={cell + ' align-top'}><p className="break-words">{row.lotNumber || '—'}</p>
                    <p className="mt-1 text-xs text-on-surface-variant">HSD: {row.expiryDate ? formatDate(row.expiryDate) : '—'}</p>
                    <p className="mt-1 text-xs text-on-surface-variant">NSX: {row.manufactureDate ? formatDate(row.manufactureDate) : '—'}</p>
                  </td>
                  <td className={cell + ' text-right align-top tabular-nums'}>{row.quantity === null ? '—' : formatQty(row.quantity)}
                    <p className="mt-1 text-xs text-on-surface-variant">{row.packaging ?? '—'}</p>
                  </td>
                  <td className={cell + ' whitespace-nowrap text-right align-top tabular-nums'}>{row.unitCost === null ? '—' : formatVnd(row.unitCost)}</td>
                  <td className={cell + ' whitespace-nowrap text-right align-top font-semibold tabular-nums'}>{row.lineTotalAmount === null ? '—' : formatVnd(row.lineTotalAmount)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
          <p className="flex items-center justify-between gap-3 border-t border-outline-variant bg-surface-container-low px-4 py-3 text-sm font-semibold">
            <span>{allValid ? 'Tổng tiền nhập hàng' : 'Tổng tiền các dòng hợp lệ'}</span>
            <span className="tabular-nums">{formatVnd(current?.issues?.length
              ? preview.rows.reduce((sum, row) => invalidRows.has(row.rowNumber) ? sum : sum + (row.lineTotalAmount ?? 0), 0)
              : preview.subtotalAmount)}</span>
          </p>
        </section>}

        {needsApproval && <aside className="flex gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950" aria-label="Yêu cầu phê duyệt">
          <Info size={18} aria-hidden="true" className="shrink-0 text-amber-600" />
          <div><p className="font-semibold">Phiếu nhập cần phê duyệt</p>
              <p className="mt-1 text-xs leading-relaxed">{preview.header?.replacementReturnId ? 'Đây là phiếu nhận hàng giao bù.' : preview.header?.purchasePlanId ? 'Phiếu có ngoại lệ so với kế hoạch.' : 'Đây là phiếu nhập đột xuất.'} Phiếu sẽ được gửi chủ cửa hàng phê duyệt trước khi cập nhật tồn kho.</p>
            {!canSubmit && <p className="mt-1 text-xs">Bạn có thể tạo phiếu nháp; nhân viên có quyền gửi duyệt sẽ thực hiện bước tiếp theo.</p>}
          </div>
        </aside>}
      </>}

      {issues.length > 0 && (
        <section className="space-y-3 rounded-xl border border-rose-200 bg-surface-container-lowest p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-rose-700">Phát hiện {issues.length} dòng không hợp lệ</h2>
            <button type="button" className={secondaryButton} onClick={() => downloadIssues(issues)}>
              <Download size={16} /> Tải báo cáo lỗi (.csv)
            </button>
          </div>
          <p className="text-sm text-on-surface-variant">Sửa các dòng dưới đây trong Excel rồi chọn lại file.</p>
          <div className="max-h-72 overflow-auto" tabIndex={0} aria-label="Bảng lỗi theo dòng Excel">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-surface-container-low text-on-surface-variant">
                <tr><th scope="col" className={cell + ' w-28'}>Dòng Excel</th><th scope="col" className={cell}>Nội dung lỗi</th></tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {issues.map(issue => (
                  <tr key={issue.rowNumber}>
                    <th scope="row" className={cell + ' align-top font-medium tabular-nums'}>{issue.rowNumber}</th>
                    <td className={cell}>{issue.messages.map((message, index) => <div key={index}>{message}</div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-outline-variant bg-surface-container-lowest px-5 py-4">
        {!preview && <Link to={pinnedPlan ? '/agent/inventory/planning?section=purchase-plans&plan=' + encodeURIComponent(pinnedPlan) : RECEIPTS_BASE}
          onClick={event => { if (creating) event.preventDefault() }} aria-disabled={creating} className={secondaryButton}>Đóng</Link>}
        {preview ? <>
          <button type="button" className={secondaryButton} disabled={creating} onClick={() => { setCheckingEnabled(false); setResult(null) }}>Quay lại</button>
        </> : null}
      </div>
    </div>
  )
}
