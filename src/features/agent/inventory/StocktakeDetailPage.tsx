import Select from '@/components/ui/Select'
import PackagingDescription from '@/components/ui/PackagingDescription'
import { useDetailBusy } from '@/hooks/useDetailBusy'
import PermissionAction from '@/components/auth/PermissionAction'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, Search } from 'lucide-react';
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
import Pagination from '@/components/ui/Pagination'
import { usePagination } from '@/hooks/usePagination'
import ConfirmModal from '@/components/ui/ConfirmModal'
import DateInput from '@/components/ui/DateInput'
import StoreProductSearch from '@/features/agent/purchases/StoreProductSearch'
import type { StoreProductRef } from '@/api/productLookupApi'
import StocktakeHistoryModal from './StocktakeHistoryModal'
import { formatVnd } from '@/utils/money';
import { formatDate, formatDateTime, formatQtyUnit, unitLabel } from '@/utils/units';
import { STOCKTAKE_REASONS, STOCKTAKE_STATUS_BADGE_CLASS, STOCKTAKE_STATUS_LABEL } from './stockLabels';
import { useStocktakeBase } from './stocktakePaths';
import './stocktakeDetail.css'
import { stocktakeEquivalent, stocktakePackaging } from './stocktakeQuantity'
import type { DisplayPackaging } from '@/utils/packagingHierarchy'
import { displayPackagingUnit, isMeasuredUnit } from '@/utils/packagingHierarchy'

function countPackaging(it: StocktakeItem) {
  const p = it.displayPackaging
  return p && isMeasuredUnit(it.baseUnit ?? '') && Number.isSafeInteger(p.conversionToBase) && p.conversionToBase > 1 && p.unitCode.toUpperCase() !== it.baseUnit?.toUpperCase() ? p : null
}

function StocktakeDifference({ value, unit, packaging }: { value: number; unit?: string | null; packaging?: DisplayPackaging | null }) {
  const equivalent = stocktakeEquivalent(Math.abs(value), unit ?? '', packaging)
  const sign = value < 0 ? '−' : value > 0 ? '+' : ''
  return <><span className="block">{equivalent ? `${sign}${equivalent.replace(/^≈ /, '')}` : `${value > 0 ? '+' : ''}${value.toLocaleString('vi-VN')}`}</span>{equivalent && <span className="block text-xs font-normal">{sign}{formatQtyUnit(Math.abs(value), unit)}</span>}</>
}

function StocktakeQuantity({ value, unit, packaging }: { value: number; unit?: string | null; packaging?: DisplayPackaging | null }) {
  const equivalent = stocktakeEquivalent(value, unit ?? '', packaging)
  return <><span className="block">{equivalent || formatQtyUnit(value, unit)}</span>{equivalent && <span className="block text-xs font-normal text-on-surface-variant">{formatQtyUnit(value, unit)}</span>}</>
}

interface LineEdit {
  counted: string
  reason: string
  note: string
  unitCost: string
}

type LineFilter = 'all' | 'uncounted' | 'differences' | 'shortage' | 'surplus' | 'stale' | 'invalid'
type Dialog = null | 'start' | 'submit' | 'recount' | 'complete' | 'cancel' | 'delete' | 'refresh' | 'add-lot' | 'history'
const noItems: StocktakeItem[] = []

function LotCheckbox({ label, checked, partial = false, disabled, onChange }: { label: string; checked: boolean; partial?: boolean; disabled: boolean; onChange: (checked: boolean) => void }) {
  return <input type="checkbox" className="stocktake-lot-checkbox" aria-label={label} aria-checked={partial ? 'mixed' : checked} checked={checked} disabled={disabled} ref={node => { if (node) node.indeterminate = partial }} onChange={e => onChange(e.target.checked)} />
}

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
  const [selectedLots, setSelectedLots] = useState<Record<string, boolean>>({})
  const quickMatchPrevious = useRef<Record<string, string>>({})
  const [filter, setFilter] = useState<LineFilter>('all')
  const [text, setText] = useState('')
  const [expandedLots, setExpandedLots] = useState<Record<string, boolean>>({})
  const [expandedProducts, setExpandedProducts] = useState<Record<string, boolean>>({})
  const rootRef = useRef<HTMLDivElement>(null)
  const [headerActionsHost, setHeaderActionsHost] = useState<HTMLElement | null>(null)
  const [saving, setSaving] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [recountReason, setRecountReason] = useState('')
  const [busy, setBusy] = useState(false)
  useDetailBusy(busy || saving)

  usePageHeader({ title: st ? `Kiểm kê ${st.stocktakeNumber}` : 'Kiểm kê kho', subtitle: st ? `${st.reason || 'Đối chiếu chênh lệch'} · ${formatDate(st.createdAt)}` : 'Đối chiếu chênh lệch' })

  useLayoutEffect(() => {
    if (!st?.id) return
    const header = rootRef.current?.closest('[role="dialog"]')?.querySelector('.modal-header')
    if (!header) return
    const host = document.createElement('div')
    host.className = 'stocktake-header-actions'
    header.append(host)
    setHeaderActionsHost(host)
    return () => { host.remove() }
  }, [st?.id])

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
      // Keep the row visible while the operator finishes entering its count/reason.
      if (filter === 'uncounted') return it.countedQuantity === null
      if (filter === 'stale') return it.isStale
      if (filter === 'invalid') return !!analyse(it).problem
      if ((filter === 'shortage' || filter === 'surplus') && !st?.countsHidden) {
        const diff = analyse(it).diff
        return !it.isStale && diff !== null && (filter === 'shortage' ? diff < 0 : diff > 0)
      }
      if (filter === 'differences' && !st?.countsHidden) {
        const a = analyse(it)
        return a.diff !== null ? a.diff !== 0 : (it.differenceQuantity ?? 0) !== 0
      }
      return true
    })
  }, [items, text, filter, analyse, st?.countsHidden])

  const comparable = !!st && !st.countsHidden && !['DRAFT', 'RECOUNT_REQUIRED'].includes(st.status)
  const productGroups = useMemo(() => {
    const keyOf = (it: StocktakeItem) => `${it.sku}:${it.baseUnit?.trim().toUpperCase() ?? ''}`
    const groups = new Map<string, { key: string; name: string; unit: string; items: StocktakeItem[]; allItems: StocktakeItem[]; system: number; counted: number; countedLines: number; diff: number; changed: number }>()
    for (const it of visible) {
      const key = keyOf(it)
      const group = groups.get(key) ?? { key, name: it.productName, unit: it.baseUnit ?? '', items: [], allItems: [], system: 0, counted: 0, countedLines: 0, diff: 0, changed: 0 }
      group.items.push(it)
      groups.set(key, group)
    }
    for (const it of items) {
      const group = groups.get(keyOf(it))
      if (!group) continue
      group.allItems.push(it)
      if (!st?.countsHidden) group.system += it.systemQuantitySnapshot
      const a = analyse(it)
      if (a.counted !== null && !it.isStale) {
        group.counted += a.counted
        group.countedLines++
        if (comparable && a.diff !== null) {
          group.diff += a.diff
          if (a.diff !== 0) group.changed++
        }
      }
    }
    return [...groups.values()]
  }, [visible, items, analyse, comparable, st?.countsHidden])
  const pagination = usePagination(productGroups, 10, `${id}:${text}:${filter}`)
  const summary = useMemo(() => {
    const groups = new Map<string, { key: string; label: string; unit: string; system: number; counted: number; countedLines: number; surplus: number; shortage: number }>()
    let counted = 0, surplus = 0, shortage = 0, matched = 0, differenceValue = 0, missingCosts = 0
    const products = new Map<string, { lines: number; counted: number }>()
    for (const it of items) {
      const product = products.get(it.sku) ?? { lines: 0, counted: 0 }
      product.lines++
      const unit = it.baseUnit?.trim().toUpperCase() ?? ''
      // Unknown units are kept per product rather than adding unrelated quantities.
      const key = unit || `unknown:${it.sku}`
      const group = groups.get(key) ?? { key, label: unit ? unitLabel(unit) : `${it.productName} (chưa có đơn vị)`, unit, system: 0, counted: 0, countedLines: 0, surplus: 0, shortage: 0 }
      if (!st?.countsHidden) group.system += it.systemQuantitySnapshot
      const a = analyse(it)
      if (a.counted !== null && !it.isStale) {
        counted++
        product.counted++
        group.counted += a.counted
        group.countedLines++
        if (comparable && a.diff === 0) matched++
        if (comparable && a.diff !== null && a.diff !== 0) {
          if (a.diff > 0) { surplus++; group.surplus += a.diff }
          else { shortage++; group.shortage -= a.diff }
          const costText = valueOf(it).unitCost.trim()
          const cost = a.needsCost ? (costText === '' ? null : Number(costText)) : it.unitCostSnapshot
          if (!isDirty(it) && it.differenceCostValue !== null) differenceValue += it.differenceCostValue
          else if (cost !== null && Number.isFinite(cost) && cost >= 0) differenceValue += a.diff * cost
          else missingCosts++
        }
      }
      groups.set(key, group)
      products.set(it.sku, product)
    }
    return { groups: [...groups.values()], products: products.size, completedProducts: [...products.values()].filter(p => p.counted === p.lines).length, counted, matched, surplus, shortage, differenceValue, missingCosts }
  }, [items, analyse, comparable, st?.countsHidden, valueOf, isDirty])

  const setEdit = (it: StocktakeItem, patch: Partial<LineEdit>) => {
    if (patch.counted !== undefined) delete quickMatchPrevious.current[it.id]
    setEdits(prev => ({ ...prev, [it.id]: { ...(prev[it.id] ?? baseEdit(it)), ...patch } }))
  }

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
      setFilter('invalid')
      setText('')
      pagination.setPage(1)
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
      setSelectedLots({})
      quickMatchPrevious.current = {}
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
  const quickMatchEnabled = editable && !st.countsHidden && !st.blindCounting
  // Quick confirmation only fills uncounted lots; preserve any actual count already entered.
  const canQuickMatch = (it: StocktakeItem) => quickMatchEnabled && !it.isStale && valueOf(it).counted.trim() === ''
  const selectableLots = pagination.paginated.flatMap(group => group.items).filter(canQuickMatch)
  const selectedForMatch = items.filter(it => selectedLots[it.id] && canQuickMatch(it))
  const toggleLots = (lots: StocktakeItem[], checked: boolean) => setSelectedLots(prev => {
    const next = { ...prev }
    for (const it of lots) if (canQuickMatch(it)) next[it.id] = checked
    return next
  })
  const confirmMatchingLots = (lots: StocktakeItem[]) => {
    if (saving || busy || !quickMatchEnabled) return
    const eligible = lots.filter(canQuickMatch)
    for (const it of eligible) quickMatchPrevious.current[it.id] = valueOf(it).counted
    setEdits(prev => {
      const next = { ...prev }
      for (const it of eligible) next[it.id] = { ...(prev[it.id] ?? baseEdit(it)), counted: String(it.systemQuantitySnapshot) }
      return next
    })
    setSelectedLots(prev => {
      const next = { ...prev }
      for (const it of eligible) delete next[it.id]
      return next
    })
  }
  const canUndoMatch = (it: StocktakeItem) => quickMatchEnabled && !it.isStale && Object.hasOwn(quickMatchPrevious.current, it.id) && valueOf(it).counted === String(it.systemQuantitySnapshot)
  const toggleMatchingLot = (it: StocktakeItem) => {
    if (saving || busy || !quickMatchEnabled) return
    if (!canUndoMatch(it)) { confirmMatchingLots([it]); return }
    const counted = quickMatchPrevious.current[it.id]
    delete quickMatchPrevious.current[it.id]
    setEdit(it, { counted })
  }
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
  const progress = items.length ? Math.round(summary.counted / items.length * 100) : 0
  const actions: RowAction[] = []
  if (canSelfComplete && has('STOCKTAKES.READ')) actions.push({ label: 'Lịch sử kiểm đếm', onClick: () => setDialog('history') })
  if (editable) actions.push({ label: 'Thêm lô ngoài danh sách', onClick: () => setDialog('add-lot') })
  if (pendingApproval && canComplete) actions.push({ label: 'Yêu cầu đếm lại', onClick: () => setDialog('recount') })
  if (active && canManageSheet) actions.push({ label: 'Hủy phiếu', permissionCodes: ['STOCKTAKES.CANCEL'], tone: 'danger', onClick: () => setDialog('cancel') })
  if (st.status === 'DRAFT' && canManageSheet) actions.push({ label: 'Xóa phiếu nháp', permissionCodes: ['STOCKTAKES.DELETE'], tone: 'danger', onClick: () => setDialog('delete') })

  return (
    <div ref={rootRef} className="stocktake-detail max-w-[1600px] mx-auto flex flex-col gap-4 p-space-md">
      <section className="stocktake-summary rounded-xl border border-outline-variant bg-surface-container-lowest p-3" aria-label="Tổng quan kiểm kê">
        <dl className="stocktake-overview-grid text-sm text-on-surface-variant [&_dd]:mt-1 [&_dd]:text-xl [&_dd]:font-semibold [&_dd]:tabular-nums">
          <div className="stocktake-overview-card"><dt>Sản phẩm</dt><dd className="text-on-surface">{summary.completedProducts}/{summary.products}</dd></div>
          <div className="stocktake-overview-card"><dt>Lô đã đếm</dt><dd className="text-on-surface">{summary.counted}/{items.length}</dd></div>
          <div className="stocktake-overview-card"><dt>Lô thừa / thiếu</dt><dd>{!comparable ? '—' : <><span className="text-emerald-600">{summary.surplus}</span> / <span className="text-rose-600">{summary.shortage}</span></>}</dd></div>
          <div className="stocktake-overview-card"><dt>Giá trị lệch</dt><dd className={summary.differenceValue < 0 ? 'text-rose-600' : summary.differenceValue > 0 ? 'text-emerald-600' : 'text-on-surface'}>{!comparable ? '—' : summary.missingCosts ? 'Chưa đủ giá vốn' : formatVnd(summary.differenceValue)}</dd>{dirtyItems.length > 0 && <p>Tạm tính · {dirtyItems.length} dòng chưa lưu</p>}</div>
        </dl>
        <div className="stocktake-progress flex items-center gap-2 text-xs"><span>Tiến độ kiểm kê</span><progress className="block h-1.5 min-w-0 flex-1 overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-surface-container-high [&::-webkit-progress-value]:bg-emerald-600 [&::-moz-progress-bar]:bg-emerald-600" value={progress} max={100} aria-label="Tiến độ kiểm kê" /><strong>{progress}%</strong></div>
        {items.length > 0 && <details className="mt-3 text-xs text-on-surface-variant"><summary className="cursor-pointer font-medium">Xem tổng số lượng theo đơn vị</summary><div className="mt-2 max-h-48 overflow-auto rounded-lg border border-outline-variant" role="region" aria-label="Tổng số lượng theo đơn vị" tabIndex={0}>
          <table className="stocktake-summary-table w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 text-on-surface-variant"><tr>
              <th className="px-3 py-2 text-left">Đơn vị</th><th className="px-3 py-2 text-right">{st.status === 'DRAFT' ? 'Sổ sách dự kiến' : 'Tổng sổ sách'}</th>
              <th className="px-3 py-2 text-right">Tổng thực đếm</th><th className="px-3 py-2 text-right">Thừa</th><th className="px-3 py-2 text-right">Thiếu</th>
            </tr></thead>
            <tbody className="divide-y divide-outline-variant">{summary.groups.map(group => <tr key={group.key}>
              <th scope="row" className="px-3 py-2 text-left font-medium">{group.label}</th>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{st.countsHidden ? '—' : formatQtyUnit(group.system, group.unit)}</td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{group.countedLines ? formatQtyUnit(group.counted, group.unit) : 'Chưa đếm'}</td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-emerald-700">{comparable && group.countedLines ? formatQtyUnit(group.surplus, group.unit) : '—'}</td>
              <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap font-semibold text-rose-600">{comparable && group.countedLines ? formatQtyUnit(group.shortage, group.unit) : '—'}</td>
            </tr>)}</tbody>
          </table>
        </div><p className="mt-2">{st.countsHidden ? 'Kiểm đếm ẩn sổ sách: chưa hiển thị số sổ sách và chênh lệch.' : !comparable ? 'Bắt đầu kiểm kê để chụp số sổ sách.' : 'Thừa / thiếu chỉ tính lô đã đếm hợp lệ; không tính lô chưa đếm hoặc cần đếm lại.'}</p></details>}
        {st.note && <p className="mt-2 text-xs text-on-surface-variant">Ghi chú: {st.note}</p>}
        {st.recountReason && <p className="mt-2 text-xs text-amber-800">Lý do yêu cầu đếm lại: {st.recountReason}</p>}
        {st.status === 'APPROVED' && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant pt-3 text-xs">
          <div className="flex items-center gap-2"><CheckCircle2 size={16} className="shrink-0 text-emerald-600" /><div><p className="font-semibold">Đã duyệt lúc {formatDateTime(st.completedAt)}</p><p className="mt-1 text-on-surface-variant">{st.movements.length ? `Phiếu điều chỉnh: ${st.movements.map(m => m.movementNumber).join(', ')}` : 'Không có chênh lệch, không phát sinh phiếu kho.'}</p></div></div>
          {st.movements.length > 0 && <Link to={`${base.slice(0, base.lastIndexOf('/'))}/movements`} className="font-semibold text-emerald-700 hover:underline">Xem biến động kho</Link>}
        </div>}
      </section>

      {editable && staleItems.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2" role="alert">
          <div className="flex items-start gap-2">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <details><summary className="cursor-pointer"><strong>{staleItems.length} lô bị cũ:</strong> cần làm mới sổ sách và đếm lại.</summary>
              <p className="mt-1 max-w-xl text-xs">Có phiếu kho phát sinh sau lúc chụp sổ sách và trước khi đếm. Làm mới chỉ xóa số đếm của các lô bị cũ; các lô khác giữ nguyên. Có thể đếm lại ngay.</p>
            </details>
          </div>
          <PermissionAction codes={["STOCKTAKES.REFRESH_STALE"]}><button type="button" onClick={() => setDialog('refresh')} className="h-9 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium shadow-sm shrink-0">
            Làm mới các dòng bị cũ
          </button></PermissionAction>
        </div>
      ) : null}

      {st.status === 'RECOUNT_REQUIRED' && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Chủ cửa hàng yêu cầu kiểm đếm lại. Bấm Bắt đầu đếm lại, nhập số đếm mới rồi gửi duyệt.</p>}
      {pendingApproval && <p role="status" className="rounded-lg bg-sky-50 p-3 text-sm text-sky-900">Phiếu đang chờ Chủ cửa hàng phê duyệt. Tồn kho chưa được điều chỉnh; số đếm đã gửi được khóa.</p>}
      {editable ? (
        <details className="text-xs text-slate-600"><summary className="cursor-pointer">Hướng dẫn kiểm kê</summary><p className="mt-1">
          {st.countsHidden ? 'Lưu số đếm của tất cả lô để mở phần đối chiếu và nhập lý do chênh lệch.' :
            st.blindCounting ? 'Đã khóa số đếm. Bổ sung lý do và giá vốn cho các lô chênh lệch trước khi gửi duyệt.' :
              'Lưu số đếm và bổ sung lý do cho từng lô chênh lệch trước khi gửi duyệt.'}
        </p></details>
      ) : null}

      {(editable || pendingApproval) && blockers.length > 0 ? (
        <p className="text-xs text-amber-800" role="status">
          Chưa thể {pendingApproval ? 'phê duyệt' : 'gửi duyệt'}: {blockers.join('; ')}{pendingApproval && staleItems.length > 0 ? '; yêu cầu đếm lại để cập nhật số liệu' : ''}.
        </p>
      ) : null}

      <div className="stocktake-list bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <h2 className="text-sm font-semibold">Danh sách kiểm đếm</h2>
        </div>
      <div className="flex flex-wrap items-center gap-3 px-4 pb-3">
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
            ...(comparable ? [{ value: 'shortage', label: 'Chỉ lô thiếu hàng' }, { value: 'surplus', label: 'Chỉ lô thừa hàng' }] : []),
            { value: 'stale', label: 'Chỉ lô bị cũ' },
            { value: 'invalid', label: 'Cần bổ sung thông tin' },
          ]}
        />
      </div>

        {quickMatchEnabled && <div className="stocktake-bulk-confirm">
          <span>Chọn lô đã kiểm tra khớp sổ sách</span>
          <button type="button" className="stocktake-match-button" disabled={saving || busy || selectedForMatch.length === 0} onClick={() => confirmMatchingLots(selectedForMatch)}><CheckCircle2 size={14} />Xác nhận khớp ({selectedForMatch.length})</button>
          <span className="text-on-surface-variant">Điền thực đếm bằng sổ sách, sau đó bấm Lưu số đếm.</span>
        </div>}
        <div className="stocktake-groups max-h-[520px] overflow-auto overscroll-contain rounded-lg border border-outline-variant" role="region" aria-label="Danh sách lô kiểm đếm" tabIndex={0}>
          <table className={`stocktake-tree-table stocktake-count-table w-full table-fixed text-left ${st.countsHidden ? 'is-blind' : ''} ${quickMatchEnabled ? 'has-quick-match' : ''}`}>
            <colgroup>{quickMatchEnabled && <col className="stocktake-selection-col" />}<col className="stocktake-product-col" />{!st.countsHidden && <col className="stocktake-book-col" />}<col className="stocktake-count-col" />{!st.countsHidden && <><col className="stocktake-diff-col" /><col className="stocktake-reason-col" /></>}<col className="stocktake-progress-col" />{quickMatchEnabled && <col className="stocktake-actions-col" />}</colgroup>
            <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-on-surface-variant"><tr>{quickMatchEnabled && <th className="stocktake-selection-cell"><LotCheckbox label="Chọn các lô chưa đếm trên trang" checked={selectableLots.length > 0 && selectableLots.every(it => selectedLots[it.id])} partial={selectableLots.some(it => selectedLots[it.id]) && !selectableLots.every(it => selectedLots[it.id])} disabled={saving || busy || selectableLots.length === 0} onChange={checked => toggleLots(selectableLots, checked)} /></th>}<th>Sản phẩm / Lô</th>{!st.countsHidden && <th>Sổ sách</th>}<th>Thực đếm</th>{!st.countsHidden && <><th>Lệch</th><th>Lý do</th></>}<th className="text-right">Trạng thái</th>{quickMatchEnabled && <th className="text-right">Thao tác</th>}</tr></thead>
            {productGroups.length === 0 ? <tbody><tr><td colSpan={st.countsHidden ? 3 : quickMatchEnabled ? 8 : 6} className="text-center text-on-surface-variant">{items.length === 0 ? 'Phiếu không có lô nào.' : 'Không có dòng nào phù hợp bộ lọc.'}</td></tr></tbody> : pagination.paginated.map((group, index) => {
              const firstPackaging = group.allItems[0]?.displayPackaging
              const commonPackaging = group.allItems.every(it => it.displayPackaging?.unitCode === firstPackaging?.unitCode && it.displayPackaging?.conversionToBase === firstPackaging?.conversionToBase) ? firstPackaging : null
              const packDescription = stocktakePackaging(group.unit, commonPackaging)
              const groupSelectable = group.items.filter(canQuickMatch)
              const isOpen = (expandedProducts[group.key] ?? index === 0) || showErrors && group.items.some(it => isDirty(it) && analyse(it).problem)
              return <tbody key={`${group.key}:${filter}`} className="stocktake-product-group" id={`stocktake-product-${group.allItems[0].id}`} aria-label={`${group.name} · ${group.allItems.length} lô hàng`} data-product={group.key}>
                <tr className="stocktake-product-row">
                  {quickMatchEnabled && <td className="stocktake-selection-cell"><LotCheckbox label={`Chọn các lô chưa đếm của ${group.name}`} checked={groupSelectable.length > 0 && groupSelectable.every(it => selectedLots[it.id])} partial={groupSelectable.some(it => selectedLots[it.id]) && !groupSelectable.every(it => selectedLots[it.id])} disabled={saving || busy || groupSelectable.length === 0} onChange={checked => toggleLots(groupSelectable, checked)} /></td>}
                  <td><button type="button" className="stocktake-product-toggle flex w-full items-start gap-1 text-left" aria-label={`Mở lô sản phẩm ${group.name}`} aria-expanded={isOpen} aria-controls={`stocktake-product-${group.allItems[0].id}`} onClick={() => setExpandedProducts(prev => ({ ...prev, [group.key]: !isOpen }))}>
                    <ChevronDown size={14} className="stocktake-group-chevron mt-0.5 shrink-0" /><span><span className="block font-semibold">{group.name}</span><span className="block text-xs font-normal text-on-surface-variant">{packDescription || (group.unit ? `Đơn vị: ${unitLabel(group.unit)}` : 'Chưa có quy cách')}</span></span>
                  </button></td>
                  {!st.countsHidden && <td className="font-semibold"><StocktakeQuantity value={group.system} unit={group.unit} packaging={commonPackaging} /></td>}
                  <td className="font-semibold">{group.countedLines ? <StocktakeQuantity value={group.counted} unit={group.unit} packaging={commonPackaging} /> : '—'}</td>
                  {!st.countsHidden && <td className={`font-semibold ${group.diff < 0 ? 'text-rose-600' : group.diff > 0 ? 'text-emerald-700' : ''}`}>{comparable && group.countedLines ? <StocktakeDifference value={group.diff} unit={group.unit} packaging={commonPackaging} /> : '—'}</td>}
                  {!st.countsHidden && <td />}
                  <td className="text-right text-xs tabular-nums">{group.countedLines}/{group.allItems.length}</td>
                  {quickMatchEnabled && <td />}
                </tr>

              {isOpen && group.items.map(it => {
                const v = valueOf(it)
                const a = analyse(it)
                const dirty = isDirty(it)
                const diff = a.counted === null ? null : a.diff ?? it.differenceQuantity
                const unitCost = a.needsCost ? (v.unitCost.trim() === '' ? null : Number(v.unitCost)) : it.unitCostSnapshot
                const value = dirty && a.diff !== null && unitCost !== null ? a.diff * unitCost : it.differenceCostValue
                const rowProblem = showErrors && dirty ? a.problem : null
                const reasonLabel = STOCKTAKE_REASONS.find(r => r.value === it.reasonCode)?.label ?? it.reasonCode
                const pack = countPackaging(it)
                const conversion = pack?.conversionToBase ?? 1
                const numericCount = v.counted === '' ? null : Number(v.counted)
                const packCount = numericCount === null ? '' : Math.floor(numericCount / conversion)
                const remainder = numericCount === null ? '' : numericCount % conversion
                const showRemainder = !!pack && ((!st.countsHidden && it.systemQuantitySnapshot % conversion !== 0) || (it.countedQuantity !== null && it.countedQuantity % conversion !== 0) || (numericCount !== null && numericCount % conversion !== 0))
                return <Fragment key={it.id}><tr className={`stocktake-lot-row ${it.isStale ? 'bg-amber-50' : dirty ? 'bg-sky-50/50' : ''}`}>
                  {quickMatchEnabled && <td className="stocktake-selection-cell"><LotCheckbox label={`Chọn lô ${it.lotNumber || it.sku}`} checked={!!selectedLots[it.id] && canQuickMatch(it)} disabled={saving || busy || !canQuickMatch(it)} onChange={checked => toggleLots([it], checked)} /></td>}
                  <td>
                    <div className="flex items-center gap-2">
                      <button type="button" className="stocktake-lot-toggle" aria-label={`Chi tiết lô ${it.lotNumber || it.sku}`} aria-expanded={!!expandedLots[it.id] || !!rowProblem || a.needsCost} aria-controls={`stocktake-lot-${it.id}`} onClick={() => setExpandedLots(prev => ({ ...prev, [it.id]: !prev[it.id] }))}>
                        <ChevronDown size={16} aria-hidden="true" />
                      </button><div><span className="font-medium">{it.lotNumber || `Lô thứ ${group.allItems.indexOf(it) + 1}`}</span><p className="text-xs text-on-surface-variant">{it.expiryDate ? formatDate(it.expiryDate) : 'Chưa rõ HSD'}</p></div>
                    </div>
                    {it.isStale && <p className="text-xs text-amber-700">Cần đếm lại</p>}
                  </td>
                  {!st.countsHidden && <td className="tabular-nums"><StocktakeQuantity value={it.systemQuantitySnapshot} unit={it.baseUnit} packaging={it.displayPackaging} /></td>}
                  <td>
                    {editable ? <div className="space-y-1"><div className="flex items-center gap-1.5">
                      <input data-count-input type="number" min={0} inputMode="numeric" aria-label={`Số đếm lô ${it.lotNumber ?? ''} ${it.productName}`}
                        className={`${cellInput} stocktake-count-input min-w-0 w-full tabular-nums`} value={pack ? packCount : v.counted} placeholder="Nhập SL"
                        disabled={it.isStale || saving || (!!st.blindCounting && it.countedQuantity !== null)}
                        onChange={e => setEdit(it, { counted: e.target.value === '' ? '' : pack ? String(Number(e.target.value) * conversion + Number(remainder)) : e.target.value })}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); focusNext(e.currentTarget) } }} />
                      <span className="shrink-0 text-xs text-on-surface-variant">{pack ? displayPackagingUnit(pack) : unitLabel(it.baseUnit)}</span>
                    </div>{showRemainder && <div className="flex items-center gap-1.5"><input data-count-input type="number" min={0} max={conversion - 1} step={1} inputMode="numeric" className={`${cellInput} stocktake-count-input min-w-0 w-full tabular-nums`} value={remainder} placeholder="Lẻ" aria-label={`Số lẻ lô ${it.lotNumber ?? ''} ${it.productName}`} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); focusNext(e.currentTarget) } }} disabled={it.isStale || saving || (!!st.blindCounting && it.countedQuantity !== null)} onChange={e => setEdit(it, { counted: e.target.value === '' && numericCount === null ? '' : String(Number(packCount) * conversion + Number(e.target.value)) })} /><span className="shrink-0 text-xs text-on-surface-variant">{unitLabel(it.baseUnit)} lẻ</span></div>}{pack && numericCount !== null && <p className="text-xs text-on-surface-variant">= {formatQtyUnit(numericCount, it.baseUnit)}</p>}</div> : it.countedQuantity === null ? <span className="text-slate-400">Chưa đếm</span> : <StocktakeQuantity value={it.countedQuantity} unit={it.baseUnit} packaging={it.displayPackaging} />}
                  </td>
                  {!st.countsHidden && <td className={`tabular-nums font-semibold ${diff === null || it.isStale || diff === 0 ? 'text-slate-400' : diff < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {diff === null || it.isStale ? '—' : <StocktakeDifference value={diff} unit={it.baseUnit} packaging={it.displayPackaging} />}
                  </td>}

                  {!st.countsHidden && <td className="stocktake-reason-cell">{editable ? <Select className={`${cellInput} w-full`} value={v.reason} disabled={it.isStale || saving} onChange={e => setEdit(it, { reason: e.target.value })} aria-label={`Lý do chênh lệch lô ${it.lotNumber || it.sku}`} aria-invalid={a.diff !== null && a.diff !== 0 && !v.reason || undefined}>
                    <option value="">Chọn lý do...</option>
                    {STOCKTAKE_REASONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
                  </Select> : reasonLabel || '—'}</td>}
                  <td className="stocktake-line-status text-xs">{it.isStale ? <span className="text-amber-700">Cần đếm lại</span> : a.counted === null ? <span className="text-slate-400">Chưa đếm</span> : st.countsHidden ? <span className="text-emerald-600">Đã đếm</span> : diff === 0 ? <span className="inline-flex items-center gap-1 text-emerald-600"><CheckCircle2 size={12} />Khớp</span> : diff !== null ? <span className={diff < 0 ? 'text-rose-600' : 'text-emerald-700'}>{diff < 0 ? 'Thiếu hàng' : 'Thừa hàng'}</span> : '—'}</td>
                  {quickMatchEnabled && <td><div className="stocktake-quick-actions">
                    <button type="button" className={`stocktake-match-button ${a.counted !== null && diff === 0 && !it.isStale ? 'is-confirmed' : ''}`} aria-label={`Xác nhận khớp lô ${it.lotNumber || it.sku}`} aria-pressed={canUndoMatch(it)} title={canUndoMatch(it) ? 'Bỏ xác nhận khớp chưa lưu' : 'Điền thực đếm bằng sổ sách'} disabled={saving || busy || (!canQuickMatch(it) && !canUndoMatch(it))} onClick={() => toggleMatchingLot(it)}><CheckCircle2 size={13} />Khớp</button>
                  </div></td>}
                </tr>
                {(expandedLots[it.id] || rowProblem || a.needsCost) && <tr className="stocktake-lot-expanded"><td colSpan={st.countsHidden ? 3 : quickMatchEnabled ? 8 : 6}><div id={`stocktake-lot-${it.id}`} role="region" aria-label={`Thông tin lô ${it.lotNumber || it.sku}`}>
                      <div className="stocktake-lot-fields">
                  <p className={`text-xs ${it.isStale ? 'text-amber-700' : diff === null || st.countsHidden ? 'text-slate-500' : diff < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>{it.isStale ? 'Cần đếm lại' : a.counted === null ? 'Chưa đếm' : st.countsHidden ? 'Đã đếm' : diff === 0 ? <span className="inline-flex items-center gap-1"><CheckCircle2 size={12} /> Khớp sổ sách</span> : diff !== null && diff < 0 ? `Thiếu ${formatQtyUnit(-diff, it.baseUnit)}` : diff !== null ? `Thừa ${formatQtyUnit(diff, it.baseUnit)}` : '—'}</p>
                        <div className="stocktake-lot-packaging"><PackagingDescription packaging={it.displayPackaging} baseUnit={it.baseUnit ?? ''} /></div>
                        {it.expiryDate && <p>HSD {formatDate(it.expiryDate)}</p>}
                        {!st.countsHidden && <p>Giá trị chênh lệch: {value == null ? 'Chưa xác định' : formatVnd(value)}</p>}
                        {!st.countsHidden && editable && a.needsCost && <label className="block">Giá vốn mỗi đơn vị (đ)
                            <input type="number" min={0} className={`${cellInput} w-full mt-1`} value={v.unitCost} disabled={it.isStale || saving}
                              onChange={e => setEdit(it, { unitCost: e.target.value })} aria-label="Giá vốn cho số lượng tăng thêm" />
                          </label>}
                        {editable ? <label className="block">Ghi chú<input className={`${cellInput} mt-1 w-full`} maxLength={500} placeholder="Ghi chú" value={v.note} disabled={it.isStale || saving} onChange={e => setEdit(it, { note: e.target.value })} aria-label="Ghi chú" /></label> : it.note && <p>Ghi chú: {it.note}</p>}
                        {rowProblem && <p className="text-rose-600" role="alert">{rowProblem}</p>}
                      </div>
                </div></td></tr>}
                </Fragment>
              })}
              </tbody>
            })}
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between border-t border-outline-variant bg-white">
          <p className="px-4 py-2 text-xs text-on-surface-variant">Trang {pagination.page}/{pagination.totalPages} · Tổng {summary.products} sản phẩm, {items.length} lô{dirtyItems.length > 0 ? ` · ${dirtyItems.length} dòng chưa lưu (giữ khi chuyển trang)` : ''}</p>
          <Pagination {...pagination} unitLabel="sản phẩm" />
        </div>
      </div>

      {headerActionsHost && createPortal(<div className="flex flex-wrap items-center justify-end gap-2"><span className={`rounded-full px-2 py-1 text-xs font-semibold ${STOCKTAKE_STATUS_BADGE_CLASS[st.status]}`}>{STOCKTAKE_STATUS_LABEL[st.status]}</span>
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
      </div>, headerActionsHost)}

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
                    {Number.isFinite(st.totals.differenceCostValue) ? formatVnd(st.totals.differenceCostValue) : 'Chưa đủ giá vốn'}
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
