import Select from '@/components/ui/Select'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import PackagingDescription from '@/components/ui/PackagingDescription'
import { useDetailBusy } from '@/hooks/useDetailBusy'
import PermissionAction from '@/components/auth/PermissionAction'
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, RefreshCw, Search } from 'lucide-react';
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import { useAuth } from '@/context/AuthContext';
import { usePermission } from '@/context/PermissionContext';
import { describeError } from '@/api/client';
import { stocktakeApi, type Stocktake, type StocktakeCount, type StocktakeItem, type StocktakeLotInput, type StocktakeReason } from '@/api/stocktakeApi';
import RowActionsMenu, { type RowAction } from '@/components/ui/RowActionsMenu'
import { inventoryApi } from '@/api/inventoryApi'
import type { InventoryLot } from '@/api/types'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import FilterSelect from '@/components/ui/FilterSelect'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import ConfirmModal from '@/components/ui/ConfirmModal'
import DateInput from '@/components/ui/DateInput'
import StoreProductSearch from '@/features/agent/purchases/StoreProductSearch'
import type { StoreProductRef } from '@/api/productLookupApi'
import StocktakeHistoryModal from './StocktakeHistoryModal'
import { formatVnd } from '@/utils/money';
import { formatDate, formatDateTime, unitLabel } from '@/utils/units';
import { STOCKTAKE_REASONS, STOCKTAKE_STATUS_BADGE_CLASS, STOCKTAKE_STATUS_LABEL } from './stockLabels';
import { useStocktakeBase } from './stocktakePaths';

interface LineEdit {
  counted: string
  reason: string
  note: string
  unitCost: string
}

type LineFilter = 'all' | 'uncounted' | 'differences' | 'stale'
type Dialog = null | 'start' | 'submit' | 'recount' | 'complete' | 'cancel' | 'delete' | 'refresh' | 'add-lot' | 'history'
const noItems: StocktakeItem[] = []

const cellInput =
  'h-9 px-2 rounded-md border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 disabled:bg-slate-50 disabled:text-slate-400'

const baseEdit = (it: StocktakeItem): LineEdit => ({
  counted: it.countedQuantity === null ? '' : String(it.countedQuantity),
  reason: it.reasonCode ?? '',
  note: it.note ?? '',
  unitCost: it.systemQuantitySnapshot === 0 && it.unitCostSnapshot !== null ? String(it.unitCostSnapshot) : '',
})

export default function StocktakeDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const base = useStocktakeBase()
  const { showToast } = useToast()
  const { user, currentRole } = useAuth()
  const { has } = usePermission()
  const canComplete = has('STOCKTAKES.COMPLETE') && (currentRole === 'agent' || currentRole === 'admin')
  const canSelfComplete = currentRole === 'agent' || currentRole === 'admin'

  const [st, setSt] = useState<Stocktake | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [edits, setEdits] = useState<Record<string, LineEdit>>({})
  const [filter, setFilter] = useState<LineFilter>('all')
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [recountReason, setRecountReason] = useState('')
  const [busy, setBusy] = useState(false)
  useDetailBusy(busy || saving)

  usePageHeader({ title: st ? `Kiểm kê ${st.stocktakeNumber}` : 'Kiểm kê kho', subtitle: 'Đếm từng lô, gửi duyệt và phê duyệt để điều chỉnh tồn kho' })

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true)
      try {
        setSt(await stocktakeApi.get(id))
        setLoadError(null)
      } catch (err) {
        if (!quiet) setLoadError(describeError(err, 'Không tải được phiếu kiểm kê'))
      } finally {
        if (!quiet) setLoading(false)
      }
    },
    [id],
  )

  useEffect(() => {
    load()
  }, [load])

  const inProgress = st?.status === 'IN_PROGRESS'

  // A sale or receipt can happen while counting: re-read the sheet when the tab gets focus so stale lines show up.
  useEffect(() => {
    if (!inProgress) return
    const onFocus = () => {
      if (!saving && dialog === null) load(true)
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [inProgress, saving, dialog, load])

  const valueOf = useCallback((it: StocktakeItem): LineEdit => edits[it.id] ?? baseEdit(it), [edits])

  const isDirty = useCallback(
    (it: StocktakeItem) => {
      const e = edits[it.id]
      if (!e) return false
      const b = baseEdit(it)
      return e.counted !== b.counted || e.reason !== b.reason || e.note !== b.note || e.unitCost !== b.unitCost
    },
    [edits],
  )

  /** What the line would be after the typed values: the live difference and what is still missing. */
  const analyse = useCallback(
    (it: StocktakeItem) => {
      const v = valueOf(it)
      if (v.counted.trim() === '') return { counted: null, diff: null, needsCost: false, problem: it.countedQuantity === null ? null : 'Nhập số đếm hoặc giữ số đã lưu' }
      const n = Number(v.counted)
      if (!Number.isInteger(n) || n < 0) return { counted: null, diff: null, needsCost: false, problem: 'Số đếm phải là số nguyên từ 0 trở lên' }
      if (st?.countsHidden) return { counted: n, diff: null, needsCost: false, problem: null }
      const diff = n - it.systemQuantitySnapshot
      const needsCost = diff > 0 && it.systemQuantitySnapshot === 0
      let problem: string | null = null
      if (diff !== 0 && !v.reason) problem = 'Chọn lý do chênh lệch'
      else if (needsCost && (v.unitCost.trim() === '' || !(Number(v.unitCost) >= 0))) problem = 'Nhập giá vốn cho số lượng tăng thêm'
      return { counted: n, diff, needsCost, problem }
    },
    [valueOf, st?.countsHidden],
  )

  const items = st?.items ?? noItems
  const dirtyItems = useMemo(() => items.filter(isDirty), [items, isDirty])
  const staleItems = useMemo(() => items.filter((i) => i.isStale), [items])
  const uncounted = useMemo(() => items.filter((i) => i.countedQuantity === null).length, [items])
  const countedByMe = !!user?.id && items.some((i) => i.countedBy === user.id)

  useEffect(() => {
    if (dirtyItems.length === 0) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirtyItems.length])

  const visible = useMemo(() => {
    const q = text.trim().toLowerCase()
    return items.filter((it) => {
      if (q && !(`${it.productName} ${it.sku} ${it.lotNumber ?? ''}`.toLowerCase().includes(q))) return false
      if (filter === 'uncounted') return it.countedQuantity === null && !isDirty(it)
      if (filter === 'stale') return it.isStale
      if (filter === 'differences' && !st?.countsHidden) {
        const a = analyse(it)
        return a.diff !== null ? a.diff !== 0 : (it.differenceQuantity ?? 0) !== 0
      }
      return true
    })
  }, [items, text, filter, analyse, isDirty, st?.countsHidden])

  const setEdit = (it: StocktakeItem, patch: Partial<LineEdit>) => setEdits((prev) => ({ ...prev, [it.id]: { ...(prev[it.id] ?? baseEdit(it)), ...patch } }))

  const focusNext = (el: HTMLInputElement) => {
    const all = Array.from(document.querySelectorAll<HTMLInputElement>('input[data-count-input]:not(:disabled)'))
    all[all.indexOf(el) + 1]?.focus()
  }

  const run = async (action: () => Promise<Stocktake | void>, onOk: (res: Stocktake | void) => void, failure: string) => {
    setBusy(true)
    try {
      onOk(await action())
      setDialog(null)
    } catch (err) {
      showToast(describeError(err, failure), 'error')
    } finally {
      setBusy(false)
    }
  }

  const saveCounts = async () => {
    const rows = dirtyItems.map((it) => ({ it, a: analyse(it), v: valueOf(it) })).filter((r) => r.a.counted !== null || r.a.problem)
    const invalid = rows.filter((r) => r.a.problem)
    if (invalid.length > 0) {
      setShowErrors(true)
      showToast(`${invalid.length} dòng chưa hợp lệ, xem chú thích màu đỏ ở từng dòng`, 'warning')
      return
    }
    const counts: StocktakeCount[] = rows.map((r) => ({
      itemId: r.it.id,
      countedQuantity: r.a.counted as number,
      unitCost: r.a.needsCost ? Number(r.v.unitCost) : undefined,
      reasonCode: (r.v.reason || undefined) as StocktakeReason | undefined,
      note: r.v.note.trim() || null,
    }))
    if (counts.length === 0) {
      setEdits({})
      return
    }
    setSaving(true)
    try {
      const res = await stocktakeApi.saveCounts(id, counts)
      setSt(res)
      setEdits({})
      setShowErrors(false)
      showToast(`Đã lưu số đếm của ${counts.length} lô`, 'success')
    } catch (err) {
      showToast(describeError(err, 'Không lưu được số đếm'), 'error')
    } finally {
      setSaving(false)
    }
  }

  if (loading && !st) {
    return <div className="max-w-[1600px] mx-auto p-space-md text-on-surface-variant animate-pulse">Đang tải phiếu kiểm kê...</div>
  }
  if (!st) {
    return (
      <div className="max-w-[1600px] mx-auto p-space-md flex flex-col gap-3">
        <p className="text-rose-700">{loadError ?? 'Không tìm thấy phiếu kiểm kê.'}</p>
        <Link to={base} className="text-emerald-700 font-medium hover:underline">
          Về danh sách kiểm kê
        </Link>
      </div>
    )
  }

  const isAssignee = !st.assignedTo || st.assignedTo === user?.id
  const canManageSheet = isAssignee || canSelfComplete
  const editable = inProgress && isAssignee && has('STOCKTAKES.UPDATE')
  const pendingApproval = st.status === 'PENDING_APPROVAL'
  const active = !['APPROVED', 'CANCELLED'].includes(st.status)
  const blockers: string[] = []
  if (editable || pendingApproval) {
    if (dirtyItems.length > 0) blockers.push(`${dirtyItems.length} dòng đã sửa chưa lưu`)
    if (staleItems.length > 0) blockers.push(`${staleItems.length} dòng bị cũ cần làm mới và đếm lại`)
    if (uncounted > 0) blockers.push(`${uncounted} lô chưa đếm`)
    const incomplete = items.filter(it => it.countedQuantity !== null && analyse(it).problem && !isDirty(it)).length
    if (incomplete > 0) blockers.push(`${incomplete} lô thiếu lý do hoặc giá vốn`)
  }
  const canPressComplete = pendingApproval && canComplete && blockers.length === 0
  const progress = st.totals.lines ? Math.round(st.totals.counted / st.totals.lines * 100) : 0
  const surplus = items.filter(it => (it.differenceQuantity ?? 0) > 0).length
  const shortage = items.filter(it => (it.differenceQuantity ?? 0) < 0).length
  const actions: RowAction[] = []
  if (canSelfComplete && has('STOCKTAKES.READ')) actions.push({ label: 'Lịch sử kiểm đếm', onClick: () => setDialog('history') })
  if (editable) actions.push({ label: 'Thêm lô ngoài danh sách', onClick: () => setDialog('add-lot') })
  if (pendingApproval && canComplete) actions.push({ label: 'Yêu cầu đếm lại', onClick: () => setDialog('recount') })
  if (active && canManageSheet) actions.push({ label: 'Hủy phiếu', permissionCodes: ['STOCKTAKES.CANCEL'], tone: 'danger', onClick: () => setDialog('cancel') })
  if (st.status === 'DRAFT' && canManageSheet) actions.push({ label: 'Xóa phiếu nháp', permissionCodes: ['STOCKTAKES.DELETE'], tone: 'danger', onClick: () => setDialog('delete') })

  return (
    <div className="max-w-[1600px] mx-auto flex flex-col gap-space-lg p-space-md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Link to={base} className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900">
            <ArrowLeft size={16} /> Danh sách kiểm kê
          </Link>
          <span className="font-mono font-bold text-slate-900">{st.stocktakeNumber}</span>
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded uppercase tracking-wide ${STOCKTAKE_STATUS_BADGE_CLASS[st.status]}`}>{STOCKTAKE_STATUS_LABEL[st.status]}</span>
          <span className="text-xs text-slate-500">Tạo {formatDateTime(st.createdAt)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => load(true)} className="inline-flex items-center gap-2 h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium shadow-sm" title="Tải lại để thấy phiếu kho mới phát sinh">
            <RefreshCw size={16} /> Tải lại
          </button>
          {pendingApproval && canComplete &&
            <button type="button" onClick={() => setDialog('complete')} disabled={!canPressComplete} className="h-10 px-4 rounded-lg bg-emerald-600 text-white text-sm font-medium disabled:opacity-50">Phê duyệt kiểm kê</button>
          }
          {(st.status === 'DRAFT' || st.status === 'RECOUNT_REQUIRED') && canManageSheet ? (
              <PermissionAction codes={["STOCKTAKES.START"]}><button type="button" onClick={() => setDialog('start')} className="h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium shadow-sm">
                {st.status === 'RECOUNT_REQUIRED' ? 'Bắt đầu đếm lại' : 'Bắt đầu kiểm kê'}
              </button></PermissionAction>
          ) : null}
          {editable ? (
            <>
              <PermissionAction codes={["STOCKTAKES.UPDATE"]}><button
                type="button"
                onClick={saveCounts}
                disabled={saving || dirtyItems.length === 0}
                className="h-10 px-4 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium shadow-sm disabled:opacity-50"
              >
                {saving ? 'Đang lưu...' : dirtyItems.length > 0 ? `Lưu số đếm (${dirtyItems.length})` : 'Lưu số đếm'}
              </button></PermissionAction>
                <PermissionAction codes={["STOCKTAKES.UPDATE"]}><button
                  type="button"
                  onClick={() => setDialog('submit')}
                  disabled={blockers.length > 0}
                  className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium shadow-sm disabled:opacity-50"
                >
                  <CheckCircle2 size={16} /> Gửi duyệt
                </button></PermissionAction>
            </>
          ) : null}
          <RowActionsMenu actions={actions} triggerLabel={`Thao tác phiếu ${st.stocktakeNumber}`} disabled={busy || saving} />
        </div>
      </div>

      {st.note ? <p className="text-sm text-slate-600 -mt-2">Ghi chú: {st.note}</p> : null}
      {(st.reason || st.assignedName) && <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-on-surface-variant">
        {st.reason && <div><dt className="inline">Lý do · </dt><dd className="inline font-semibold text-on-surface">{st.reason}</dd></div>}
        {st.assignedName && <div><dt className="inline">Người thực hiện · </dt><dd className="inline font-semibold text-on-surface">{st.assignedName}</dd></div>}
      </dl>}
      {st.recountReason && <p className="text-sm text-amber-800">Lý do yêu cầu đếm lại: {st.recountReason}</p>}

      <section className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4" aria-label="Tổng quan kiểm kê">
        <dl className="grid grid-cols-2 gap-3 text-xs text-on-surface-variant sm:grid-cols-4 [&_dd]:mt-1 [&_dd]:text-lg [&_dd]:font-semibold [&_dd]:tabular-nums">
          <div><dt>Tổng số lô</dt><dd className="text-on-surface">{st.totals.lines}</dd></div>
          <div><dt>Đã kiểm đếm</dt><dd className="text-on-surface">{st.totals.counted}/{st.totals.lines}</dd></div>
          <div><dt>Lô thừa / thiếu</dt><dd>{st.countsHidden ? '—' : <><span className="text-emerald-600">{surplus}</span> / <span className="text-rose-600">{shortage}</span></>}</dd></div>
          <div><dt>Giá trị chênh lệch ròng</dt><dd className={st.totals.differenceCostValue < 0 ? 'text-rose-600' : st.totals.differenceCostValue > 0 ? 'text-emerald-600' : 'text-on-surface'}>{st.countsHidden ? '—' : formatVnd(st.totals.differenceCostValue)}</dd></div>
        </dl>
        <div className="mt-3 border-t border-outline-variant pt-3">
          <div className="flex justify-between text-xs"><span>Tiến độ kiểm kê</span><strong>{progress}%</strong></div>
          <progress className="my-2 block h-2 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-surface-container-high [&::-webkit-progress-value]:bg-emerald-600 [&::-moz-progress-bar]:bg-emerald-600" value={progress} max={100} aria-label="Tiến độ kiểm kê" />
          <p className="text-xs text-on-surface-variant">{uncounted ? `Còn ${uncounted} lô chưa kiểm đếm` : st.totals.lines ? 'Đã đếm đủ các lô' : 'Chưa có lô trong phạm vi'}</p>
        </div>
      </section>

      {st.status === 'DRAFT' ? (
        <p className="text-sm text-sky-800 bg-sky-50 border border-sky-200 rounded-lg px-3 py-2">
          Phiếu đang ở dạng nháp. Hệ thống chụp số sổ sách khi bấm <strong>Bắt đầu kiểm kê</strong>.
        </p>
      ) : null}

      {editable && staleItems.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2" role="alert">
          <span className="flex items-start gap-2">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>
              <strong>{staleItems.length} lô bị cũ:</strong> có phiếu kho (bán, nhập, điều chỉnh...) phát sinh sau lúc chụp số sổ sách và trước khi bạn đếm, nên số sổ sách không còn đúng. Làm mới rồi đếm lại đúng những lô này (các lô khác giữ nguyên).
              <span className="block mt-1 text-amber-800">
                Làm mới xong là đếm lại được ngay, không cần chờ.
              </span>
            </span>
          </span>
          <PermissionAction codes={["STOCKTAKES.REFRESH_STALE"]}><button type="button" onClick={() => setDialog('refresh')} className="h-9 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium shadow-sm shrink-0">
            Làm mới các dòng bị cũ
          </button></PermissionAction>
        </div>
      ) : null}

      {st.status === 'RECOUNT_REQUIRED' && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Chủ cửa hàng yêu cầu kiểm đếm lại. Bấm Bắt đầu đếm lại, nhập số đếm mới rồi gửi duyệt.</p>}
      {pendingApproval && <p role="status" className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900">Phiếu đang chờ Chủ cửa hàng phê duyệt. Tồn kho chưa được điều chỉnh; số đếm đã gửi được khóa.</p>}
      {editable ? (
        <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          {st.countsHidden ? 'Lưu số đếm của tất cả lô để mở phần đối chiếu và nhập lý do chênh lệch.' :
            st.blindCounting ? 'Đã khóa số đếm. Bổ sung lý do và giá vốn cho các lô chênh lệch trước khi gửi duyệt.' :
              'Lưu số đếm và bổ sung lý do cho từng lô chênh lệch trước khi gửi duyệt.'}
        </p>
      ) : null}

      {(editable || pendingApproval) && blockers.length > 0 ? (
        <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
          Chưa thể {pendingApproval ? 'phê duyệt' : 'gửi duyệt'}: {blockers.join('; ')}{pendingApproval && staleItems.length > 0 ? '; yêu cầu đếm lại để cập nhật số liệu' : ''}.
        </p>
      ) : null}

      {st.status === 'APPROVED' ? (
        <div className="text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
          Đã duyệt lúc {formatDateTime(st.completedAt)}.{' '}
          {st.movements.length > 0 ? (
            <>
              Phiếu kho đã ghi để điều chỉnh chênh lệch:{' '}
              {st.movements.map((m) => (
                <span key={m.id} className="inline-block font-mono text-xs bg-white border border-emerald-200 rounded px-2 py-0.5 mr-1">
                  {m.movementNumber}
                </span>
              ))}
              (xem ở{' '}
              <Link to="/agent/inventory/history" className="font-medium underline">
                Biến động kho
              </Link>
              )
            </>
          ) : (
            'Không có chênh lệch nên không phát sinh phiếu kho.'
          )}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 shadow-sm"
            placeholder="Lọc theo sản phẩm, mã hoặc số lô..."
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <FilterSelect
          label="Phạm vi kiểm kê"
          value={filter}
          onChange={(v) => setFilter(v as LineFilter)}
          options={[
            { value: 'all', label: 'Tất cả các dòng' },
            { value: 'uncounted', label: 'Chỉ lô chưa đếm' },
            ...(!st.countsHidden ? [{ value: 'differences', label: 'Chỉ lô có chênh lệch' }] : []),
            { value: 'stale', label: 'Chỉ lô bị cũ' },
          ]}
        />
        <span className="text-xs text-slate-500">
          Hiện {visible.length}/{items.length} dòng
        </span>
      </div>

      <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <h2 className="text-sm font-semibold">Danh sách kiểm đếm</h2>
          <span className="text-xs text-on-surface-variant">{st.totals.lines} lô hàng</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-surface-container-low text-xs text-on-surface-variant uppercase tracking-wider border-b border-outline-variant">
              <tr>
                <th className="py-3 px-4 font-medium">Sản phẩm / Lô</th>
                {!st.countsHidden && <th className="py-3 px-3 font-medium text-right">Sổ sách</th>}
                <th className="py-3 px-3 font-medium text-right">Thực đếm</th>
                {!st.countsHidden && <th className="py-3 px-3 font-medium text-right">Lệch</th>}
                <th className="py-3 px-3 font-medium">Trạng thái</th>
                {!st.countsHidden && <th className="py-3 px-3 font-medium text-right">Giá trị</th>}
                {!st.countsHidden && <th className="py-3 px-3 font-medium">Lý do</th>}
                <th className="py-3 px-4 font-medium">Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/50 text-sm">
              {visible.length === 0 ? (
                <EmptyTableRow colSpan={st.countsHidden ? 4 : 8} message={items.length === 0 ? 'Phiếu không có lô nào.' : 'Không có dòng nào phù hợp bộ lọc.'} />
              ) : (
                visible.map((it) => {
                  const v = valueOf(it)
                  const a = analyse(it)
                  const dirty = isDirty(it)
                  const diff = a.diff ?? it.differenceQuantity
                  const unitCost = a.needsCost ? (v.unitCost.trim() === '' ? null : Number(v.unitCost)) : it.unitCostSnapshot
                  const value = dirty && a.diff !== null && unitCost !== null ? a.diff * unitCost : it.differenceCostValue
                  const rowProblem = showErrors && dirty ? a.problem : null
                  const reasonLabel = STOCKTAKE_REASONS.find((r) => r.value === it.reasonCode)?.label ?? it.reasonCode
                  return (
                    <tr key={it.id} className={it.isStale ? 'bg-amber-50' : dirty ? 'bg-sky-50/50' : ''}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{it.productName}</div>
                        <div className="text-xs text-on-surface-variant">{[it.lotNumber || it.sku, unitLabel(it.baseUnit)].filter(Boolean).join(' · ')}</div>
                        <PackagingDescription packaging={it.displayPackaging} baseUnit={it.baseUnit ?? ''} />
                        {it.expiryDate ? <div className="text-xs text-slate-500">HSD {formatDate(it.expiryDate)}</div> : null}
                      </td>
                      {!st.countsHidden && <td className="py-2.5 px-3 text-right"><QuantityDisplay value={it.systemQuantitySnapshot} baseUnit={it.baseUnit ?? ''} packaging={it.displayPackaging} intent="equivalent" /></td>}
                      <td className="py-2.5 px-3 text-right">
                        {editable ? (
                          <>
                            <input
                              data-count-input
                              type="number"
                              min={0}
                              inputMode="numeric"
                              aria-label={`Số đếm lô ${it.lotNumber ?? ''} ${it.productName}`}
                              className={`${cellInput} w-24 text-right tabular-nums`}
                              value={v.counted}
                              placeholder="—"
                              disabled={it.isStale || saving || (!!st.blindCounting && it.countedQuantity !== null)}
                              onChange={(e) => setEdit(it, { counted: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  focusNext(e.currentTarget)
                                }
                              }}
                            />
                            <span className="ml-1 text-xs text-on-surface-variant">{unitLabel(it.baseUnit)}</span>
                            {it.isStale ? <div className="text-[11px] font-medium text-amber-700 mt-1">Cần đếm lại</div> : null}
                          </>
                        ) : it.countedQuantity === null ? (
                          <span className="text-slate-400">Chưa đếm</span>
                        ) : (
                          <QuantityDisplay value={it.countedQuantity} baseUnit={it.baseUnit ?? ''} packaging={it.displayPackaging} intent="equivalent" className="font-medium" />
                        )}
                      </td>
                      {!st.countsHidden && <td className={`py-2.5 px-3 text-right tabular-nums font-semibold ${diff === null || diff === 0 ? 'text-slate-400' : diff < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                        <QuantityDisplay value={diff} baseUnit={it.baseUnit ?? ''} packaging={it.displayPackaging} intent="equivalent" signed />
                      </td>}
                      <td className="py-2.5 px-3 whitespace-nowrap text-xs font-medium">
                        {it.isStale ? <span className="text-amber-700">Cần đếm lại</span> :
                          a.counted === null ? <span className="text-on-surface-variant">Chưa đếm</span> :
                          st.countsHidden ? 'Đã đếm' : diff === 0 ? <span className="text-emerald-800">Khớp</span> :
                          diff !== null && diff < 0 ? <span className="text-rose-600">Thiếu hàng</span> :
                          <span className="text-emerald-600">Thừa hàng</span>}
                      </td>
                      {!st.countsHidden && <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                        {value === null || value === undefined || value === 0 ? <span className="text-slate-400">-</span> : formatVnd(value)}
                      </td>}
                      {!st.countsHidden && <td className="py-2.5 px-3 min-w-[180px]">
                        {editable ? (
                          <>
                            <Select className={`${cellInput} w-full`} value={v.reason} disabled={it.isStale || saving} onChange={(e) => setEdit(it, { reason: e.target.value })} aria-label="Lý do chênh lệch">
                              <option value="">{a.diff !== null && a.diff !== 0 ? 'Chọn lý do...' : '-'}</option>
                              {STOCKTAKE_REASONS.map((r) => (
                                <option key={r.value} value={r.value}>
                                  {r.label}
                                </option>
                              ))}
                            </Select>
                            {a.needsCost ? (
                              <input
                                type="number"
                                min={0}
                                className={`${cellInput} w-full mt-1`}
                                placeholder="Giá vốn mỗi đơn vị (đ)"
                                value={v.unitCost}
                                disabled={it.isStale || saving}
                                onChange={(e) => setEdit(it, { unitCost: e.target.value })}
                                aria-label="Giá vốn cho số lượng tăng thêm"
                              />
                            ) : null}
                            {rowProblem ? <div className="text-[11px] text-rose-600 mt-1">{rowProblem}</div> : null}
                          </>
                        ) : (
                          <span>{reasonLabel ?? '-'}</span>
                        )}
                      </td>}
                      <td className="py-2.5 px-4 min-w-[160px]">
                        {editable ? (
                          <input className={`${cellInput} w-full`} maxLength={500} placeholder="Ghi chú" value={v.note} disabled={it.isStale || saving} onChange={(e) => setEdit(it, { note: e.target.value })} aria-label="Ghi chú" />
                        ) : (
                          <span className="text-slate-600">{it.note ?? ''}</span>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {dialog === 'history' && <StocktakeHistoryModal id={id} items={items} onClose={() => setDialog(null)} />}
      {dialog === 'add-lot' && <AddLotDialog existing={items} busy={busy} onClose={() => setDialog(null)}
        onAdd={body => run(() => stocktakeApi.addLot(id, body), r => { if (r) { setSt(r); setFilter('all'); setText('') } }, 'Không thêm được lô')} />}

      <PermissionAction codes={["STOCKTAKES.START"]}><ConfirmModal
        open={dialog === 'start'}
        title="Bắt đầu kiểm kê"
        message="Hệ thống chụp số sổ sách và mở nhập số đếm. Lô có biến động trước khi lưu số đếm sẽ cần cập nhật sổ sách và đếm lại."
        confirmLabel="Bắt đầu"
        busy={busy}
        onConfirm={() => run(() => stocktakeApi.start(id), (r) => r && setSt(r), 'Không bắt đầu được phiếu')}
        onClose={() => setDialog(null)}
      /></PermissionAction>
      <PermissionAction codes={["STOCKTAKES.REFRESH_STALE"]}><ConfirmModal
        open={dialog === 'refresh'}
        title="Làm mới các dòng bị cũ"
        message={`${staleItems.length} lô sẽ được chụp lại số sổ sách mới nhất và xóa số đếm đã nhập của chúng, bạn cần đếm lại đúng những lô này. Các lô khác không đổi.`}
        confirmLabel="Làm mới"
        busy={busy}
        onConfirm={() =>
          run(
            () => stocktakeApi.refreshStale(id),
            (r) => {
              if (!r) return
              const stale = new Set(staleItems.map((i) => i.id))
              setEdits((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !stale.has(key))))
              setSt(r)
              showToast('Đã làm mới, hãy đếm lại các lô vừa được làm mới', 'info')
            },
            'Không làm mới được các dòng bị cũ',
          )
        }
        onClose={() => setDialog(null)}
      /></PermissionAction>
      <PermissionAction codes={["STOCKTAKES.COMPLETE"]}><ConfirmModal
        open={dialog === 'complete'}
        title="Phê duyệt kiểm kê"
        message={
          <>
            {countedByMe && canSelfComplete ? (
              <p><strong>Bạn đang phê duyệt phiếu do mình đếm.</strong> Bạn có chắc muốn tự phê duyệt? Thao tác này sẽ được ghi vào nhật ký hoạt động.</p>
            ) : null}
            <p>
              {st.totals.withDifference > 0 ? (
                <>
                  Có <strong>{st.totals.withDifference} lô chênh lệch</strong>, tổng giá trị{' '}
                  <strong className={st.totals.differenceCostValue < 0 ? 'text-rose-600' : 'text-emerald-700'}>
                    {st.totals.differenceCostValue > 0 ? '+' : ''}
                    {formatVnd(st.totals.differenceCostValue)}
                  </strong>
                  . Hệ thống sẽ ghi phiếu điều chỉnh tăng và giảm kho tương ứng.
                </>
              ) : (
                <>Không có chênh lệch, số sổ sách khớp số đếm. Phiếu được chốt mà không phát sinh phiếu kho.</>
              )}
            </p>
            <p className="mt-2 text-slate-500">Sau khi hoàn thành, phiếu và các phiếu điều chỉnh không sửa hay xóa được.</p>
          </>
        }
        confirmLabel="Phê duyệt kiểm kê"
        tone={st.totals.withDifference > 0 ? 'danger' : 'primary'}
        busy={busy}
        onConfirm={() =>
          run(
            () => stocktakeApi.complete(id),
            (r) => {
              if (!r) return
              setSt(r)
              setEdits({})
              showToast(r.movements.length > 0 ? `Đã duyệt, ghi ${r.movements.length} phiếu điều chỉnh kho` : 'Đã duyệt kiểm kê, không có chênh lệch', 'success')
            },
            'Không phê duyệt được kiểm kê',
          )
        }
        onClose={() => setDialog(null)}
      /></PermissionAction>
      <ConfirmModal open={dialog === 'submit'} title="Gửi duyệt kiểm kê" message="Số đếm sẽ được khóa để Chủ cửa hàng kiểm tra. Tồn kho chỉ được điều chỉnh sau khi phê duyệt." confirmLabel="Gửi duyệt" busy={busy}
        onConfirm={() => run(() => stocktakeApi.submit(id), r => { if (r) { setSt(r); setEdits({}) } }, 'Không gửi duyệt được phiếu')}
        onClose={() => setDialog(null)} />
      <ConfirmModal open={dialog === 'recount'} title="Yêu cầu kiểm đếm lại" message="Kết quả hiện tại được lưu trong nhật ký. Hệ thống lấy lại số sổ sách mới và xóa số đếm để nhân viên kiểm đếm lại toàn bộ phiếu." confirmLabel="Yêu cầu đếm lại" busy={busy}
        confirmDisabled={!recountReason.trim()}
        onConfirm={() => run(() => stocktakeApi.requestRecount(id, recountReason.trim()), r => { if (r) { setSt(r); setEdits({}); setRecountReason('') } }, 'Không yêu cầu đếm lại được')}
        onClose={() => setDialog(null)}>
        <label className="block text-sm">Lý do yêu cầu đếm lại<textarea aria-label="Lý do yêu cầu đếm lại" className="mt-2 w-full rounded border border-slate-200 p-2" maxLength={1000} value={recountReason} onChange={e => setRecountReason(e.target.value)} /></label>
      </ConfirmModal>
      <ConfirmModal
        open={dialog === 'cancel'}
        title="Hủy phiếu kiểm kê"
        message="Phiếu bị hủy, số đã đếm không được ghi vào kho. Có thể tạo phiếu mới sau."
        confirmLabel="Hủy phiếu"
        tone="danger"
        busy={busy}
        onConfirm={() => run(() => stocktakeApi.cancel(id, cancelReason.trim()), (r) => r && setSt(r), 'Không hủy được phiếu')}
        onClose={() => setDialog(null)}
      >
        <div className="space-y-1">
          <label className="text-sm font-medium text-slate-700" htmlFor="st-cancel-reason">
            Lý do (không bắt buộc)
          </label>
          <textarea
            id="st-cancel-reason"
            className="w-full min-h-[64px] px-3 py-2 rounded-lg border border-slate-200 text-sm focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
            maxLength={1000}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
          />
        </div>
      </ConfirmModal>
      <PermissionAction codes={["STOCKTAKES.DELETE"]}><ConfirmModal
        open={dialog === 'delete'}
        title="Xóa phiếu nháp"
        message="Phiếu nháp chưa bắt đầu đếm sẽ bị xóa."
        confirmLabel="Xóa phiếu"
        tone="danger"
        busy={busy}
        onConfirm={() =>
          run(
            () => stocktakeApi.remove(id),
            () => {
              showToast('Đã xóa phiếu nháp', 'success')
              navigate(base)
            },
            'Không xóa được phiếu',
          )
        }
        onClose={() => setDialog(null)}
      /></PermissionAction>
    </div>
  )
}

function AddLotDialog({ existing, busy, onAdd, onClose }: { existing: StocktakeItem[]; busy: boolean; onAdd: (body: StocktakeLotInput) => void; onClose: () => void }) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState('')
  const [lots, setLots] = useState<InventoryLot[]>([])
  const [error, setError] = useState('')
  const [completedTerm, setCompletedTerm] = useState('')
  const [mode, setMode] = useState<'existing' | 'new' | 'missing'>('existing')
  const [product, setProduct] = useState<StoreProductRef | null>(null)
  const [number, setNumber] = useState('')
  const [manufactured, setManufactured] = useState('')
  const [expiry, setExpiry] = useState('')
  const term = useDebouncedValue(search.trim())
  useEffect(() => {
    if (!term) return
    let cancelled = false
    inventoryApi.getLots({ search: term, pageSize: 50 }).then(result => {
      if (!cancelled) { setLots(result.items); setError('') }
    }).catch(err => { if (!cancelled) setError(describeError(err, 'Không tìm được lô')) })
      .finally(() => { if (!cancelled) setCompletedTerm(term) })
    return () => { cancelled = true }
  }, [term])
  const available = lots.filter(lot => !existing.some(item => item.inventoryLotId === lot.id))
  const searching = !!search.trim() && completedTerm !== search.trim()
  const payload: StocktakeLotInput | null = mode === 'missing' ? { includeMissing: true }
    : mode === 'new' ? product && number.trim() ? { discoveredLot: { storeProductId: product.id,
      lotNumber: number.trim(), manufacturingDate: manufactured || null, expiryDate: expiry || null } } : null
    : !searching && selected && !error ? { inventoryLotId: selected } : null
  return <ConfirmModal open title="Thêm lô ngoài danh sách" message="Chọn cách bổ sung lô vào phiếu kiểm kê." confirmLabel="Thêm lô" busy={busy}
    confirmDisabled={!payload} onClose={onClose} onConfirm={() => { if (payload) onAdd(payload) }}>
    <Select aria-label="Cách bổ sung lô" value={mode} onChange={e => setMode(e.target.value as typeof mode)}>
      <option value="existing">Tìm lô đã có</option><option value="missing">Nạp các lô phát sinh trong phạm vi</option>
      <option value="new">Khai báo lô phát hiện chưa có trong sổ</option>
    </Select>
    {mode === 'new' && <div className="space-y-2">
      <StoreProductSearch onPick={setProduct} />
      {product && <p className="text-sm">{product.name}</p>}
      <label className="block">Số lô <input className={cellInput} maxLength={100} value={number} onChange={e => setNumber(e.target.value)} /></label>
      <label className="block">Ngày sản xuất <DateInput value={manufactured} onChange={e => setManufactured(e.target.value)} /></label>
      <label className="block">Hạn sử dụng <DateInput value={expiry} onChange={e => setExpiry(e.target.value)} /></label>
      <p className="text-sm">Lô ở trạng thái cách ly. Số lượng chỉ được cập nhật khi phiếu kiểm kê được duyệt.</p>
    </div>}
    {mode === 'existing' && <>
    <input aria-label="Tìm lô" className={`${cellInput} w-full`} placeholder="Nhập mã hoặc tên sản phẩm, số lô…" value={search}
      onChange={e => { setSearch(e.target.value); setSelected('') }} />
    {search.trim() && (searching ? <p role="status" className="text-sm">Đang tìm lô…</p> : error ? <p role="alert" className="text-sm text-rose-600">{error}</p> :
      available.length ? <Select aria-label="Chọn lô phát hiện" value={selected} className="w-full" onChange={e => setSelected(e.target.value)}>
        <option value="">Chọn lô phát hiện…</option>
        {available.map(lot => <option key={lot.id} value={lot.id}>{lot.productName} · {lot.lotNumber || lot.sku}</option>)}
      </Select> : <p className="text-sm text-on-surface-variant">Không có lô phù hợp ngoài danh sách.</p>)}
    </>}
  </ConfirmModal>
}
