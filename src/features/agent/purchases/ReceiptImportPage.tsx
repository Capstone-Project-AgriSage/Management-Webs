import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Download, FileUp, LoaderCircle, LockKeyhole } from 'lucide-react'
import { ApiError, describeError, saveBlob } from '@/api/client'
import { goodsReceiptsApi, type ReceiptImportPreview } from '@/api/goodsReceiptsApi'
import { loadReceivingPlans, purchasePlansApi, receivingPlanStatuses, type PurchasePlan, type PurchasePlanListItem } from '@/api/purchasePlansApi'
import Select from '@/components/ui/Select'
import StatusBadge from '@/components/ui/StatusBadge'
import { vnDate } from '@/utils/date'
import PermissionAction from '@/components/auth/PermissionAction'
import DateInput from '@/components/ui/DateInput'
import { usePageHeader } from '@/context/PageHeaderContext'
import { usePermission } from '@/context/PermissionContext'
import { useToast } from '@/context/ToastContext'
import { useDetailBusy } from '@/hooks/useDetailBusy'
import { formatDate, formatQty } from '@/utils/units'
import SupplierSelect from './SupplierSelect'
import { RECEIPTS_BASE, importColumnLabel, localInputToIso, nowLocalInput, receiptApprovalReasonLabel, translateImportMessage } from './receiptLabels'

const MAX_BYTES = 2 * 1024 * 1024
const inputClassName = 'w-full h-10 px-3 rounded-lg border border-outline-variant bg-surface text-sm text-on-surface focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500'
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
  return <ReceiptImportForm key={pinnedPlan} pinnedPlan={pinnedPlan} />
}

function ReceiptImportForm({ pinnedPlan }: { pinnedPlan: string }) {
  usePageHeader({ title: 'Nhập hàng từ Excel', subtitle: 'Tạo phiếu nhập hàng từ danh sách sản phẩm trong Excel' })
  const { showToast } = useToast()
  const { has } = usePermission()
  const canPreview = has('GOODS_RECEIPTS.PREVIEW_IMPORT')
  const navigate = useNavigate()
  const mayChoosePlan = has('REPLENISHMENT.READ')
  const [source, setSource] = useState<'plan' | 'unplanned'>('plan')
  const planned = mayChoosePlan && source === 'plan'
  const [planChoice, setPlanChoice] = useState(pinnedPlan)
  const purchasePlanId = planned && planChoice ? planChoice : undefined
  const [plans, setPlans] = useState<PurchasePlanListItem[] | null>(null)
  const [planListError, setPlanListError] = useState('')
  const [planResult, setPlanResult] = useState<{ id: string; plan?: PurchasePlan; error?: string } | null>(null)
  const activePlan = planResult?.id === purchasePlanId ? planResult?.plan : undefined
  const planError = (planResult?.id === purchasePlanId ? planResult?.error : undefined) || planListError
  const fileInput = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)

  const [manualSupplier, setManualSupplier] = useState('')
  const supplierId = planned ? activePlan?.supplierId ?? '' : manualSupplier
  const [received, setReceived] = useState(() => {
    const [date, time] = nowLocalInput().split('T')
    return { date, time }
  })
  const receivedAt = received.date && received.time ? received.date + 'T' + received.time : ''
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [deliveryReference, setDeliveryReference] = useState('')
  const [invoiceDate, setInvoiceDate] = useState('')
  const [note, setNote] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [fileProblem, setFileProblem] = useState('')
  const [downloading, setDownloading] = useState(false)
  const [creating, setCreating] = useState(false)
  useDetailBusy(creating)

  useEffect(() => {
    if (!planned) return
    const controller = new AbortController()
    loadReceivingPlans(controller.signal).then(result => {
      if (!controller.signal.aborted) { setPlans(result); setPlanListError('') }
    }).catch(error => {
      if (!controller.signal.aborted) setPlanListError(describeError(error, 'Không tải được danh sách kế hoạch'))
    })
    return () => controller.abort()
  }, [planned])

  useEffect(() => {
    if (!purchasePlanId) return
    const controller = new AbortController()
    purchasePlansApi.get(purchasePlanId, controller.signal).then(plan => {
      if (controller.signal.aborted) return
      setPlanResult(receivingPlanStatuses.some(status => status === plan.status)
        ? { id: purchasePlanId, plan }
        : { id: purchasePlanId, error: 'Kế hoạch này đã ngừng nhận hàng.' })
    }).catch(error => {
      if (!controller.signal.aborted) setPlanResult({ id: purchasePlanId, error: describeError(error, 'Không tải được kế hoạch') })
    })
    return () => controller.abort()
  }, [purchasePlanId])

  const invoice = invoiceNumber.trim() || null
  const header = useMemo(() => ({
    supplierId,
    receivedAt: localInputToIso(receivedAt),
    supplierInvoiceNumber: invoice,
    supplierDeliveryReference: deliveryReference.trim() || null,
    purchasePlanId,
  }), [supplierId, receivedAt, invoice, deliveryReference, purchasePlanId])

  const check = useMemo(() => canPreview && file && header.supplierId && header.receivedAt
    ? { header, file }
    : null, [canPreview, file, header])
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
  const allValid = !!preview && preview.rowCount > 0 && preview.validRowCount === preview.rowCount
    && issues.length === 0 && !duplicateInvoice && !current?.problem

  function resetFile() {
    setFile(null)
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
    }
  }

  const downloadTemplate = async () => {
    setDownloading(true)
    try {
      const { blob, fileName } = await goodsReceiptsApi.downloadTemplate({ purchasePlanId, supplierId: supplierId || undefined })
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
    try {
      const receipt = await goodsReceiptsApi.importFile({
        ...check.header,
        supplierInvoiceDate: invoiceDate || null,
        note: note.trim() || null,
      }, check.file)
      showToast('Đã tạo phiếu nháp ' + receipt.receiptNumber + '. Kiểm tra các dòng hàng rồi xác nhận hoặc gửi duyệt.', 'success')
      navigate(RECEIPTS_BASE + '/' + receipt.id)
    } catch (error) {
      const problem = importProblem(error, 'Không tạo được phiếu từ file')
      const newIssues = confirmationIssues(error)
      if (error instanceof ApiError && [400, 404, 409, 422].includes(error.status)) {
        setResult({ check, preview, problem: newIssues.length ? 'Dữ liệu đã thay đổi. Hãy sửa các dòng bên dưới rồi chọn lại file.' : problem, issues: newIssues })
      } else {
        showToast(problem, 'error')
      }
    } finally {
      submitting.current = false
      setCreating(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-4 p-space-md text-on-surface">
      <section className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
        <fieldset disabled={creating} className="space-y-2">
          <legend className="mb-2 font-semibold">Hình thức nhập hàng</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <label className="inline-flex items-center gap-2">
              <input type="radio" name="excel-source" className="accent-primary" checked={planned}
                disabled={!mayChoosePlan} onChange={() => { resetFile(); setSource('plan') }} />
              Theo kế hoạch
            </label>
            <label className="inline-flex items-center gap-2">
              <input type="radio" name="excel-source" className="accent-primary" checked={!planned}
                onChange={() => { resetFile(); setSource('unplanned') }} />
              Nhập đột xuất
            </label>
          </div>
        </fieldset>
        {planned && <div className="space-y-2">
          <label htmlFor="im-plan" className="block text-sm font-medium">Kế hoạch nhập hàng *</label>
          <Select id="im-plan" className={inputClassName} value={purchasePlanId ?? ''} disabled={creating || !plans?.length}
            onChange={event => { resetFile(); setPlanResult(null); setPlanChoice(event.target.value) }}>
            <option value="">{!plans ? 'Đang tải…' : plans.length ? 'Chọn kế hoạch nhập hàng' : 'Không có kế hoạch còn chờ nhận'}</option>
            {purchasePlanId && !plans?.some(plan => plan.id === purchasePlanId) && <option value={purchasePlanId}>
              {activePlan ? activePlan.planNumber + ' · ' + activePlan.supplierName : 'Kế hoạch đã chọn'}
            </option>}
            {plans?.map(plan => <option key={plan.id} value={plan.id}>{plan.planNumber} · {plan.supplierName}</option>)}
          </Select>
          {planError && <p role="alert" className="text-sm text-rose-700">{planError}</p>}
          {activePlan && <div className="space-y-2 rounded-lg border border-outline-variant bg-surface-container-low p-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>{activePlan.planNumber}</strong>
              <StatusBadge size="xs" label={activePlan.status === 'ORDERED' ? 'Đang chờ nhận' : 'Nhận một phần'} />
            </div>
            <p className="text-on-surface-variant">Ngày dự kiến nhận {vnDate(activePlan.expectedOn)}</p>
            <dl className="grid grid-cols-3 gap-2">
              <div><dt>Sản phẩm kế hoạch</dt><dd className="font-semibold">{activePlan.lines.length}</dd></div>
              <div><dt>Đã nhận đủ</dt><dd className="font-semibold">{activePlan.lines.filter(line => line.remainingBaseQuantity === 0).length}</dd></div>
              <div><dt>Còn chờ nhận</dt><dd className="font-semibold">{activePlan.lines.filter(line => line.remainingBaseQuantity > 0).length}</dd></div>
            </dl>
          </div>}
        </div>}
      </section>

      <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
        <h2 className="mb-3 font-semibold">Thông tin phiếu nhập</h2>
        <fieldset disabled={creating} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="im-supplier" className="text-sm font-medium">Nhà cung cấp *</label>
            {planned ? <>
              <div className="relative">
                <input id="im-supplier" className={inputClassName + ' pr-9'} readOnly value={activePlan?.supplierName ?? ''} />
                <LockKeyhole size={15} aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant" />
              </div>
              <p className="text-xs text-on-surface-variant">Tự động lấy từ kế hoạch nhập hàng.</p>
            </> : <SupplierSelect id="im-supplier" value={manualSupplier} onChange={id => { resetFile(); setManualSupplier(id) }} />}
          </div>
          <div className="space-y-1">
            <label htmlFor="im-date" className="text-sm font-medium">Ngày nhận hàng *</label>
            <DateInput id="im-date" className={inputClassName} value={received.date} max={nowLocalInput().slice(0, 10)}
              onChange={event => setReceived({ ...received, date: event.target.value })} />
          </div>
          <div className="space-y-1">
            <label htmlFor="im-time" className="text-sm font-medium">Giờ nhận hàng *</label>
            <input id="im-time" type="time" className={inputClassName} value={received.time} onChange={event => setReceived({ ...received, time: event.target.value })} />
          </div>
          <div className="space-y-1">
            <label htmlFor="im-inv" className="text-sm font-medium">Số hóa đơn</label>
            <input id="im-inv" className={inputClassName} maxLength={100} value={invoiceNumber} onChange={event => setInvoiceNumber(event.target.value)} />
          </div>
          <div className="space-y-1">
            <label htmlFor="im-invdate" className="text-sm font-medium">Ngày hóa đơn</label>
            <DateInput id="im-invdate" className={inputClassName} value={invoiceDate} onChange={event => setInvoiceDate(event.target.value)} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="im-delivery" className="text-sm font-medium">Mã chứng từ giao hàng</label>
            <input id="im-delivery" className={inputClassName} maxLength={100} value={deliveryReference} onChange={event => setDeliveryReference(event.target.value)} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <label htmlFor="im-note" className="text-sm font-medium">Ghi chú</label>
            <textarea id="im-note" className={inputClassName + ' min-h-20 py-2'} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} />
          </div>
        </fieldset>
      </section>

      <section className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">File Excel</h2>
          <PermissionAction codes={['GOODS_RECEIPTS.READ']}>
            <button type="button" className={secondaryButton} onClick={downloadTemplate} disabled={downloading || creating || (planned && !activePlan)}>
              <Download size={16} /> {downloading ? 'Đang tải…' : planned ? 'Tải mẫu theo kế hoạch' : 'Tải file mẫu'}
            </button>
          </PermissionAction>
        </div>
        <p className="text-sm text-on-surface-variant">{planned ? 'Mẫu điền sẵn sản phẩm và tiến độ. Chỉ điền các ô thực nhận, mỗi lô một dòng.' : 'Điền từ dòng 6 của trang Nhập hàng.'} Định dạng .xlsx, tối đa 500 dòng và 2 MB.</p>
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-outline-variant bg-surface-container-low/50 p-4"
          onDragOver={event => event.preventDefault()} onDrop={event => {
            event.preventDefault()
            const selected = event.dataTransfer.files[0]
            if (selected && canPreview && !creating && header.supplierId && header.receivedAt) pickFile(selected)
          }}>
          {canPreview && (
            <>
              <input ref={fileInput} id="im-file" type="file" accept=".xlsx" className="hidden"
                aria-label="File Excel"
                onChange={event => {
                  const selected = event.target.files?.[0]
                  if (selected) pickFile(selected)
                  event.target.value = ''
                }} />
              <button type="button" className={secondaryButton} onClick={() => fileInput.current?.click()}
                disabled={creating || !header.supplierId || !header.receivedAt}>
                <FileUp size={16} /> {file ? 'Thay đổi file' : 'Chọn file Excel'}
              </button>
            </>
          )}
          <div className="min-w-0 flex-1 text-sm text-on-surface-variant">
            {file && <p className="break-all font-medium text-on-surface">{file.name} <span className="text-on-surface-variant">({Math.max(1, Math.round(file.size / 1024))} KB)</span></p>}
            <p role="status" className="flex items-center gap-2">
              {!canPreview ? 'Bạn chưa có quyền kiểm tra file nhập hàng.'
                : !header.supplierId || !header.receivedAt ? 'Chọn nhà cung cấp và thời điểm nhận hàng.'
                : validating ? <><LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> Đang kiểm tra file…</>
                : allValid ? <span className={exceptionRows.length ? 'font-medium text-amber-800' : 'font-medium text-emerald-700'}>{exceptionRows.length ? 'File hợp lệ, có ngoại lệ cần duyệt' : 'File hợp lệ'}</span>
                : issues.length ? <span className="font-medium text-rose-700">File có dòng lỗi</span>
                : duplicateInvoice ? 'Đã kiểm tra · Trùng số hóa đơn'
                : current?.problem || fileProblem ? 'Kiểm tra chưa thành công'
                : 'Kéo thả hoặc chọn file để kiểm tra tự động.'}
            </p>
          </div>
        </div>
        {(fileProblem || current?.problem || duplicateInvoice) && (
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
            {fileProblem || current?.problem || ('Số hóa đơn đã được nhà cung cấp sử dụng trên phiếu ' + duplicateInvoice + '. Hãy kiểm tra lại số hóa đơn.')}
          </p>
        )}
      </section>

      {preview && (
        <section className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
          <div className="space-y-3 px-4 py-4 sm:px-5">
            <h2 className="font-semibold">Xem trước dữ liệu nhập hàng</h2>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div><dt className="text-on-surface-variant">Tổng số dòng</dt><dd className="text-xl font-semibold tabular-nums">{preview.rowCount}</dd></div>
              <div><dt className="text-on-surface-variant">Hợp lệ</dt><dd className="text-xl font-semibold tabular-nums text-emerald-700">{preview.rowCount - issues.length}</dd></div>
              <div><dt className="text-on-surface-variant">Cần duyệt</dt><dd className="text-xl font-semibold tabular-nums text-amber-800">{exceptionRows.length}</dd></div>
              <div><dt className="text-on-surface-variant">Có lỗi</dt><dd className="text-xl font-semibold tabular-nums text-rose-700">{issues.length}</dd></div>
            </dl>
          </div>
          <div className="max-h-96 overflow-auto border-y border-outline-variant" tabIndex={0} aria-label="Bảng xem trước phiếu nhập">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-surface-container-low text-xs text-on-surface-variant">
                <tr>
                  {['Dòng Excel', 'Sản phẩm', 'Quy cách', 'Số lô', 'NSX', 'HSD', 'SL thực nhận', 'Giá nhập', 'Thành tiền', 'Kết quả kiểm tra'].map((label, index) => (
                    <th key={label} scope="col" className={cell + ' whitespace-nowrap font-medium' + (index >= 6 && index <= 8 ? ' text-right' : '')}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/60">
                {preview.rows.map(row => (
                  <tr key={row.rowNumber} className={invalidRows.has(row.rowNumber) ? 'bg-rose-50/70 text-slate-900' : ''}>
                    <td className={cell + ' tabular-nums'}>{row.rowNumber}</td>
                    <td className={cell}>
                      <div className="font-medium">{row.productName ?? 'Không nhận diện được'}</div>
                      <div className="text-xs">{row.sku}</div>
                    </td>
                    <td className={cell}>{row.packaging ?? '–'}</td>
                    <td className={cell}>{row.lotNumber ?? '–'}</td>
                    <td className={cell + ' whitespace-nowrap'}>{row.manufactureDate ? formatDate(row.manufactureDate) : '–'}</td>
                    <td className={cell + ' whitespace-nowrap'}>{row.expiryDate ? formatDate(row.expiryDate) : '–'}</td>
                    <td className={cell + ' text-right tabular-nums'}>{row.quantity === null ? '–' : formatQty(row.quantity)}</td>
                    <td className={cell + ' whitespace-nowrap text-right tabular-nums'}>{row.unitCost === null ? '–' : formatVnd(row.unitCost)}</td>
                    <td className={cell + ' whitespace-nowrap text-right tabular-nums'}>{row.lineTotalAmount === null ? '–' : formatVnd(row.lineTotalAmount)}</td>
                    <td className={cell + ' min-w-40'}>
                      {invalidRows.has(row.rowNumber) ? <StatusBadge label="Lỗi dữ liệu" className="text-rose-700" />
                        : row.approvalReasons?.length ? <>
                          <StatusBadge label="Cần chủ cửa hàng duyệt" className="text-amber-800" />
                          <p className="mt-1 text-xs text-on-surface-variant">{row.approvalReasons.map(receiptApprovalReasonLabel).join(' · ')}</p>
                        </> : <StatusBadge label="Hợp lệ" className="text-emerald-700" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="flex justify-between gap-3 px-4 py-3 text-sm font-semibold sm:px-5">
            <span>{allValid ? 'Tổng tiền nhập hàng' : 'Tổng tiền các dòng hợp lệ'}</span>
            <span className="tabular-nums">{formatVnd(current?.issues?.length
              ? preview.rows.reduce((sum, row) => invalidRows.has(row.rowNumber) ? sum : sum + (row.lineTotalAmount ?? 0), 0)
              : preview.subtotalAmount)}</span>
          </p>
        </section>
      )}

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

      <div className="flex flex-wrap justify-end gap-2">
        <Link to={pinnedPlan ? '/agent/inventory/planning?section=purchase-plans&plan=' + encodeURIComponent(pinnedPlan) : RECEIPTS_BASE} onClick={event => { if (creating) event.preventDefault() }} aria-disabled={creating}
          className={secondaryButton}>Hủy bỏ</Link>
        <PermissionAction codes={['GOODS_RECEIPTS.IMPORT']}>
          <button type="button" onClick={create} disabled={!allValid || creating}
            className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
            {creating ? 'Đang tạo phiếu…' : 'Tạo phiếu nhập hàng'}
          </button>
        </PermissionAction>
      </div>
    </div>
  )
}
