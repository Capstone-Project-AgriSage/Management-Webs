import { formatCurrency, parseVnd } from '@/utils/money'
import MoneyInput from '@/components/ui/MoneyInput'
import SearchInput from '@/components/ui/SearchInput'
import { LIST_PAGE_SIZE } from '@/utils/pagination'
import ModalLayout from '@/components/ui/ModalLayout'
import { useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Info, Loader2, Plus, X } from 'lucide-react'
import DetailModal from '@/components/ui/DetailModal'
import ConfirmModal from '@/components/ui/ConfirmModal'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import ServerPagination from '@/components/ui/ServerPagination'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import Select from '@/components/ui/Select'
import { useToast } from '@/context/ToastContext'
import { priceListsApi, type PriceList, type PriceListItem, type PriceListItemInput, type PriceListItemOption } from '@/api/priceListsApi'
import { catalogApi, flattenCatalogCategories } from '@/api/catalogApi'
import type { CatalogCategory, Paged } from '@/api/types'
import { describeApiError, rowErrors } from '@/utils/apiError'
import { formatDay } from '@/utils/creditLabels'
import './priceListItems.css'

type Line = PriceListItemOption & Partial<Pick<PriceListItem, 'id' | 'sellingPrice'>>
type Draft = { line: Line; price: string }
type SaveLine = { key: string; input: PriceListItemInput }

const PAGE_SIZE = LIST_PAGE_SIZE
const keyOf = (line: Line) => `${line.storeProductId}:${line.productPackagingId}`
const parsePrice = (text: string) => parseVnd(text)
const percent = new Intl.NumberFormat('vi-VN', { style: 'percent', maximumFractionDigits: 2 })
const needsConfirmation = 'Cần xác nhận bán dưới giá vốn'
const metricCell = 'min-w-0 px-3 py-2 tabular-nums [overflow-wrap:anywhere] max-md:block md:text-right'

function MobileColumnLabel({ children }: { children: string }) {
  return <span aria-hidden="true" className="mb-1 block text-xs text-on-surface-variant md:hidden">{children}</span>
}

interface Props {
  list: PriceList
  canEdit: boolean
  canDelete: boolean
  onClose: () => void
  onChanged: () => void
}

export default function PriceListItemsModal({ list, canEdit, canDelete, onClose, onChanged }: Props) {
  const { showToast } = useToast()
  const [result, setResult] = useState<{ key: string; data: Paged<PriceListItem> | null }>()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [productFilter, setProductFilter] = useState('')
  const [packagingFilter, setPackagingFilter] = useState('')
  const [warningFilter, setWarningFilter] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const groupsId = useId()
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [revision, setRevision] = useState(0)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickerId = useId()
  const pickerTrigger = useRef<HTMLButtonElement>(null)
  const [confirmation, setConfirmation] = useState<{ rows: SaveLine[]; count: number } | null>(null)
  const loadKey = JSON.stringify([list.id, page, debouncedSearch, revision])
  const loading = result?.key !== loadKey
  const data = loading ? null : result.data
  const loadError = !loading && !data

  useEffect(() => {
    // Do not reset a page selected while the initial 350ms debounce is still pending.
    if (search.trim() === debouncedSearch) return
    const timeout = setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPage(1)
    }, 350)
    return () => clearTimeout(timeout)
  }, [search, debouncedSearch])

  useEffect(() => {
    const controller = new AbortController()
    priceListsApi.getItems(list.id, { search: debouncedSearch || undefined, page, pageSize: PAGE_SIZE }, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return
        if (page > Math.max(1, data.totalPages)) setPage(Math.max(1, data.totalPages))
        else setResult({ key: loadKey, data })
      })
      .catch(err => {
        if (controller.signal.aborted) return
        setResult({ key: loadKey, data: null })
        showToast(describeApiError(err, 'Không tải được giá của bảng giá'), 'error')
      })
    return () => controller.abort()
  }, [list.id, page, debouncedSearch, loadKey, showToast])

  const close = () => {
    if (saving) return
    if (Object.keys(drafts).length && !window.confirm('Còn giá chưa lưu. Đóng và bỏ thay đổi?')) return
    onClose()
  }

  const closePicker = () => {
    setPickerOpen(false)
    pickerTrigger.current?.focus()
  }

  const addItems = (options: PriceListItemOption[]) => {
    if (!canEdit || saving) return
    setExpanded(previous => ({ ...previous, ...Object.fromEntries(options.map(line => [line.storeProductId, true])) }))
    setDrafts(previous => {
      const next = { ...previous }
      for (const line of options) {
        const key = keyOf(line)
        const price = line.defaultSellingPrice
        if (!next[key]) next[key] = { line, price: price != null && price > 0 ? String(price) : '' }
      }
      return next
    })
    closePicker()
  }

  const updatePrice = (line: Line, price: string) => {
    const key = keyOf(line)
    setErrors(previous => {
      if (!previous[key]) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
    setDrafts(previous => {
      const next = { ...previous }
      if (line.id && parsePrice(price) === line.sellingPrice) delete next[key]
      else next[key] = { line, price }
      return next
    })
  }

  const discardLine = (line: Line) => {
    const key = keyOf(line)
    setDrafts(previous => {
      const next = { ...previous }
      delete next[key]
      return next
    })
  }

  const submit = async (rows: SaveLine[]) => {
    if (!canEdit || saving) return
    setSaving(true)
    setErrors({})
    try {
      const res = await priceListsApi.updateItems(list.id, rows.map(row => row.input))
      showToast(`Đã lưu: ${res.created} giá mới, ${res.updated} giá cập nhật`, 'success')
      setDrafts({})
      setRevision(value => value + 1)
      onChanged()
    } catch (err) {
      const entries = Object.entries(rowErrors(err)).flatMap(([index, message]) => {
        const row = rows[Number(index)]
        return row ? [[row.key, message]] : []
      })
      setErrors(Object.fromEntries(entries))
      showToast(entries.length ? 'Có dòng chưa hợp lệ. Chưa lưu thay đổi nào.' : describeApiError(err), 'error')
    } finally {
      setSaving(false)
    }
  }

  const items = data?.items ?? []
  const currentLines = new Map(items.map(line => [keyOf(line), line]))
  const readyDrafts = Object.values(drafts).filter(({ line, price }) => line.id || price.trim())
  const isBelowCost = (line: Line, price: number) => line.averageCost != null && price < line.averageCost

  const save = () => {
    if (!canEdit || saving || pickerOpen || !readyDrafts.length) return
    if (readyDrafts.length > 500) {
      showToast('Mỗi lần lưu tối đa 500 giá', 'error')
      return
    }
    const invalid: Record<string, string> = {}
    const rows = readyDrafts.map(draft => {
      const key = keyOf(draft.line)
      const line = currentLines.get(key) ?? draft.line
      const price = parsePrice(draft.price)
      if (!(price > 0) || !Number.isSafeInteger(price)) invalid[key] = 'Nhập giá hợp lệ lớn hơn 0, số tiền nguyên đồng.'
      return { key, input: {
        storeProductId: line.storeProductId, productPackagingId: line.productPackagingId,
        sellingPrice: price, confirmBelowCost: isBelowCost(line, price) || Boolean(errors[key]?.includes(needsConfirmation)),
      } }
    })
    if (Object.keys(invalid).length) {
      setErrors(previous => ({ ...previous, ...invalid }))
      setExpanded(previous => ({ ...previous, ...Object.fromEntries(readyDrafts.filter(draft => invalid[keyOf(draft.line)]).map(draft => [draft.line.storeProductId, true])) }))
      showToast(`Có ${Object.keys(invalid).length} giá không hợp lệ. Kiểm tra các dòng đã sửa, kể cả ở trang khác.`, 'error')
      return
    }
    const count = rows.filter(row => row.input.confirmBelowCost).length
    if (count) setConfirmation({ rows, count })
    else void submit(rows)
  }

  const removeItem = async (line: Line) => {
    if (!canDelete || !line.id || saving) return
    if (!window.confirm(`Xóa giá của ${line.productName} (${line.packagingName ?? 'đơn vị cơ sở'})?`)) return
    setSaving(true)
    try {
      await priceListsApi.deleteItem(list.id, line.id)
      discardLine(line)
      setRevision(value => value + 1)
      onChanged()
      showToast('Đã xóa giá', 'success')
    } catch (err) {
      showToast(describeApiError(err), 'error')
    } finally {
      setSaving(false)
    }
  }

  const addedLines = Object.values(drafts).filter(({ line }) => !line.id).map(({ line }) => line)
  const visibleLines: Line[] = [...addedLines, ...items]
  const reviewedLines = new Map(visibleLines.map(line => [keyOf(line), line]))
  for (const draft of readyDrafts) {
    const key = keyOf(draft.line)
    if (!reviewedLines.has(key)) reviewedLines.set(key, draft.line)
  }
  const priceOf = (line: Line) => parsePrice(drafts[keyOf(line)]?.price ?? (line.sellingPrice == null ? '' : String(line.sellingPrice)))
  const lossCount = [...reviewedLines.values()].filter(line => priceOf(line) > 0 && isBelowCost(line, priceOf(line))).length
  const showActions = canEdit || canDelete
  const productOptions = [...new Map(visibleLines.map(line => [line.storeProductId, line.productName])).entries()]
  const packagingOptions = [...new Set(visibleLines.map(line => line.packagingName ?? 'Đơn vị cơ sở'))]
  const filteredLines = visibleLines.filter(line => {
    if (productFilter && line.storeProductId !== productFilter) return false
    if (packagingFilter && (line.packagingName ?? 'Đơn vị cơ sở') !== packagingFilter) return false
    const price = priceOf(line)
    if (warningFilter === 'below-cost') return price > 0 && isBelowCost(line, price)
    if (warningFilter === 'missing-cost') return line.averageCost == null
    if (warningFilter === 'invalid') return !(price > 0) || Boolean(errors[keyOf(line)])
    return true
  })
  const grouped = new Map<string, Line[]>()
  for (const line of filteredLines) {
    const group = grouped.get(line.storeProductId)
    if (group) group.push(line)
    else grouped.set(line.storeProductId, [line])
  }
  const groups = [...grouped.entries()]
  const hasFilters = Boolean(productFilter || packagingFilter || warningFilter)
  const clearFilters = () => { setProductFilter(''); setPackagingFilter(''); setWarningFilter('') }

  return (
    <>
      <DetailModal open title="Chi tiết bảng giá" onClose={close} busy={saving} widthClassName="max-w-4xl">
        <ModalLayout header={<div>
          <h2 className="text-lg font-semibold">Chi tiết bảng giá</h2>
          <p className="mt-2 text-sm text-on-surface-variant">{list.name} · {list.effectiveTo ? `${formatDay(list.effectiveFrom)} – ${formatDay(list.effectiveTo)}` : 'Không giới hạn hiệu lực'}</p>
          <p className="mt-1 text-xs text-on-surface-variant">{list.code}{!list.effectiveTo && ` · Áp dụng từ ${formatDay(list.effectiveFrom)}`}</p>
        </div>} bodyClassName="space-y-4" footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={close} disabled={saving} className="rounded-lg border border-outline-variant px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {canEdit ? 'Hủy bỏ' : 'Đóng'}
            </button>
            {canEdit && <button type="button" onClick={save} disabled={saving || pickerOpen || !readyDrafts.length}
              className="inline-flex items-center gap-2 rounded-lg bg-primary-dark px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {saving && <Loader2 size={16} className="animate-spin" />}
              Lưu thay đổi{readyDrafts.length > 0 ? ` (${readyDrafts.length})` : ''}
            </button>}
          </div>
        }>
          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput value={search} onChange={value => { setSearch(value); clearFilters() }} placeholder="Tìm sản phẩm, mã hàng..."
              className="relative min-w-0 flex-1 basis-52" />
            {search && <button type="button" aria-label="Xóa tìm kiếm" onClick={() => setSearch('')}
              className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container">
              <X size={16} aria-hidden="true" />
            </button>}
            {canEdit && <button ref={pickerTrigger} type="button" disabled={saving} aria-expanded={pickerOpen} aria-controls={pickerOpen ? pickerId : undefined}
              onClick={() => setPickerOpen(open => !open)} onKeyDown={event => {
                if (event.key !== 'Escape' || !pickerOpen) return
                event.stopPropagation()
                closePicker()
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-dark px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
              <Plus size={16} aria-hidden="true" /> Thêm sản phẩm
              <ChevronDown size={14} aria-hidden="true" className={pickerOpen ? 'rotate-180' : undefined} />
            </button>}
          </div>
          {canEdit && pickerOpen && <PriceListProductPicker id={pickerId} priceListId={list.id} drafts={drafts}
            disabled={saving} onClose={closePicker} onAdd={addItems} />}
          {addedLines.length > 0 && <p className="text-xs text-on-surface-variant">Nhập giá cho các quy cách mới cần thêm. Dòng mới để trống sẽ không được lưu.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <div className="price-list-filters">
            <Select aria-label="Lọc sản phẩm trên trang" value={productFilter} onChange={event => setProductFilter(event.target.value)} disabled={loading}
              className="max-w-52 rounded-lg border border-outline-variant bg-surface-container-lowest py-2 pl-3 pr-9 text-sm">
              <option value="">Tất cả sản phẩm</option>
              {productOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </Select>
            <Select aria-label="Lọc quy cách trên trang" value={packagingFilter} onChange={event => setPackagingFilter(event.target.value)} disabled={loading}
              className="max-w-52 rounded-lg border border-outline-variant bg-surface-container-lowest py-2 pl-3 pr-9 text-sm">
              <option value="">Tất cả quy cách</option>
              {packagingOptions.map(name => <option key={name} value={name}>{name}</option>)}
            </Select>
            {canEdit && <Select aria-label="Cảnh báo giá trên trang" value={warningFilter} onChange={event => setWarningFilter(event.target.value)} disabled={loading}
              className="max-w-52 rounded-lg border border-outline-variant bg-surface-container-lowest py-2 pl-3 pr-9 text-sm">
              <option value="">Cảnh báo giá</option>
              <option value="below-cost">Bán dưới giá vốn</option>
              <option value="missing-cost">Chưa có giá vốn</option>
              <option value="invalid">Giá chưa hợp lệ</option>
            </Select>}
            </div>
            {hasFilters && <button type="button" onClick={clearFilters} className="rounded-lg px-2 py-2 text-sm font-semibold text-primary-dark hover:bg-surface-container">Xóa bộ lọc</button>}
          </div>
          {!loading && <p className="text-xs text-on-surface-variant" aria-live="polite">{groups.length} sản phẩm · {filteredLines.length} quy cách trên trang này. Bộ lọc áp dụng trong trang; tìm kiếm trên toàn bảng giá.</p>}
          <div className="space-y-3">
            {groups.length === 0 && <div role="status" className="rounded-xl border border-dashed border-outline-variant px-4 py-8 text-center text-sm text-on-surface-variant">
              {loading ? 'Đang tải giá...' : loadError ? 'Không tải được bảng giá.' : hasFilters || debouncedSearch ? 'Không tìm thấy sản phẩm hoặc quy cách phù hợp.' : 'Bảng giá chưa có mặt hàng.'}
              {loadError && <button type="button" onClick={() => setRevision(value => value + 1)} className="ml-2 font-semibold text-primary-dark underline">Thử lại</button>}
            </div>}
            {groups.map(([productId, lines], index) => {
              const first = lines[0]
              const open = expanded[productId] ?? index === 0
              const groupLossCount = lines.filter(line => priceOf(line) > 0 && isBelowCost(line, priceOf(line))).length
              const groupErrorCount = lines.filter(line => Boolean(errors[keyOf(line)])).length
              const allAboveCost = lines.every(line => line.averageCost != null && priceOf(line) > 0 && !isBelowCost(line, priceOf(line)))
              const bodyId = `${groupsId}-${index}`
              return <section key={productId} className="price-list-product-group overflow-hidden rounded-xl border border-outline-variant">
                <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setExpanded(previous => ({ ...previous, [productId]: !open }))}
                  className="flex w-full items-center gap-2 bg-surface-container-low px-3 py-2 text-left transition-colors hover:bg-surface-container focus-visible:outline-2 focus-visible:outline-primary-dark focus-visible:-outline-offset-2">
                  <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-on-surface-variant transition-transform ${open ? '' : '-rotate-90'}`} />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="block text-[13px] font-semibold">{first.productName}</span>
                    <span className="mt-0.5 block text-[11px] text-on-surface-variant">{first.sku && `${first.sku} · `}{lines.length} quy cách{data && data.totalPages > 1 ? ' trên trang' : ' bán'}</span>
                  </span>
                  {canEdit && (groupLossCount > 0 || groupErrorCount > 0) && <AlertTriangle size={17} aria-label={groupErrorCount ? `${groupErrorCount} giá chưa hợp lệ` : `${groupLossCount} giá dưới giá vốn`} className="shrink-0 text-amber-700" />}
                </button>
                <div id={bodyId} hidden={!open}>
              <table role="table" aria-label={`Giá theo quy cách ${first.productName}`} className="w-full table-fixed text-sm max-md:block">
                <thead role="rowgroup" className="bg-surface-container-low text-left text-xs text-on-surface-variant max-md:sr-only">
                  <tr role="row" className="[&_th]:whitespace-normal">
                    <th role="columnheader" scope="col" className="w-[22%] px-3 py-3">Quy cách</th>
                    {canEdit && <th role="columnheader" scope="col" className="px-3 py-3 text-right">Giá vốn BQ</th>}
                    <th role="columnheader" scope="col" className="w-[28%] px-3 py-3 text-right">Giá bán (đ)</th>
                    {canEdit && <><th role="columnheader" scope="col" className="px-3 py-3 text-right">Lãi gộp</th><th role="columnheader" scope="col" className="w-[10%] px-3 py-3 text-right">Biên LN</th></>}
                    {showActions && <th role="columnheader" scope="col" className="w-16 px-2 py-3 text-right"><span className="sr-only">Thao tác</span></th>}
                  </tr>
                </thead>
                <tbody role="rowgroup" className="divide-y divide-outline-variant/60 max-md:block">
                  {lines.map(line => {
                    const key = keyOf(line)
                    const price = priceOf(line)
                    const profit = line.averageCost != null && price > 0 ? price - line.averageCost : null
                    const tone = profit == null ? 'text-on-surface-variant' : profit < 0 ? 'text-rose-700' : profit === 0 ? 'text-amber-800' : 'text-emerald-700'
                    return (
                      <tr key={key} role="row" className={`max-md:grid max-md:grid-cols-[repeat(2,minmax(0,1fr))] max-md:py-1 ${drafts[key] ? 'bg-surface-container-low' : ''}`}>
                        <td role="cell" className="min-w-0 px-3 py-2 [overflow-wrap:anywhere] max-md:col-span-2 max-md:block">
                          <div className="font-semibold">{line.packagingName ?? 'Đơn vị cơ sở'}</div>
                          {!line.id && <div className="mt-1 text-xs text-on-surface-variant">Chưa lưu</div>}
                        </td>
                        {canEdit && <td role="cell" className={metricCell}>
                          <MobileColumnLabel>Giá vốn bình quân</MobileColumnLabel>
                          {line.averageCost == null ? <span className="text-xs text-on-surface-variant">Chưa có giá vốn</span> : formatCurrency(line.averageCost)}
                        </td>}
                        <td role="cell" className={metricCell}>
                          <MobileColumnLabel>Giá bán (đ)</MobileColumnLabel>
                          {canEdit ? <MoneyInput
                            aria-label={`Giá ${line.productName} ${line.packagingName ?? ''}`}
                            aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `${bodyId}-${line.productPackagingId}-error` : undefined} disabled={saving}
                            title={line.defaultSellingPrice == null ? undefined : `Giá mặc định: ${formatCurrency(line.defaultSellingPrice)}`}
                            className="h-9 w-full min-w-0 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-right tabular-nums"
                            value={drafts[key]?.price ?? (line.sellingPrice == null ? '' : String(line.sellingPrice))} onChange={digits => updatePrice(line, digits)}
                          /> : formatCurrency(line.sellingPrice ?? 0)}
                          {errors[key] && <p id={`${bodyId}-${line.productPackagingId}-error`} role="alert" className="mt-1 text-left text-xs text-rose-700">{errors[key]}</p>}
                        </td>
                        {canEdit && <>
                          <td role="cell" className={`${metricCell} ${tone}`}>
                            <MobileColumnLabel>Lãi gộp</MobileColumnLabel>
                            {profit == null ? '—' : formatCurrency(profit)}
                            {profit === 0 && <div className="text-xs">Hòa vốn</div>}
                            {profit != null && profit < 0 && <div className="text-xs">Bán dưới giá vốn</div>}
                          </td>
                          <td role="cell" className={`${metricCell} ${tone}`}>
                            <MobileColumnLabel>Biên lợi nhuận</MobileColumnLabel>
                            {profit == null ? '—' : percent.format(profit / price)}
                          </td>
                        </>}
                        {showActions && <td role="cell" className="px-2 py-2 text-right max-md:col-start-2 max-md:block max-md:justify-self-end">
                          {(!line.id || canDelete) && <RowActionsMenu triggerLabel={`Thao tác giá ${line.productName} ${line.packagingName ?? ''}`} actions={[{
                            label: line.id ? 'Xóa giá' : 'Bỏ dòng mới', icon: 'delete', tone: 'danger',
                            onClick: () => {
                              if (saving) return
                              if (line.id) void removeItem(line)
                              else discardLine(line)
                            },
                          }]} />}
                        </td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
                  {canEdit && <div className="border-t border-outline-variant/60 px-3 py-2 text-[11px]">
                    {groupErrorCount > 0 ? <p className="flex items-center gap-2 text-rose-700"><AlertTriangle size={15} aria-hidden="true" />Có {groupErrorCount} giá chưa hợp lệ. Kiểm tra trước khi lưu.</p>
                      : groupLossCount > 0 ? <p className="flex items-center gap-2 text-rose-700"><AlertTriangle size={15} aria-hidden="true" />Có {groupLossCount} quy cách đang bán dưới giá vốn.</p>
                      : allAboveCost ? <p className="flex items-center gap-2 text-emerald-700"><CheckCircle2 size={15} aria-hidden="true" />Giá bán các quy cách không thấp hơn giá vốn.</p>
                      : <p className="flex items-center gap-2 text-on-surface-variant"><Info size={15} aria-hidden="true" />Nhập giá bán và bổ sung giá vốn để kiểm tra lợi nhuận.</p>}
                  </div>}
                </div>
              </section>
            })}
          </div>
          {data && data.totalPages > 1 && <ServerPagination page={page} pageSize={PAGE_SIZE} totalCount={data.totalCount} totalPages={data.totalPages} unitLabel="quy cách" onPageChange={value => { setPage(value); clearFilters() }} />}
          {canEdit && lossCount > 0 && <p role="status" className="flex items-center gap-2 text-sm font-medium text-rose-700">
            <AlertTriangle size={16} aria-hidden="true" /> Có {lossCount} dòng giá dưới giá vốn trong trang này hoặc trong phần đang sửa.
          </p>}
          <p className="text-xs text-on-surface-variant">Giá theo quy cách, đơn vị VND.{canEdit && ' Lãi gộp ước tính theo giá vốn hiện tại và giá bán ghi nhận, chưa tách thuế.'}</p>
        </ModalLayout>
      </DetailModal>
      <ConfirmModal open={confirmation !== null} title="Xác nhận bán dưới giá vốn" tone="danger"
        message={`Có ${confirmation?.count ?? 0} dòng giá cần xác nhận bán dưới giá vốn. Bạn có muốn lưu các mức giá này?`}
        confirmLabel="Xác nhận và lưu" onClose={() => setConfirmation(null)}
        onConfirm={() => {
          if (!confirmation) return
          setConfirmation(null)
          void submit(confirmation.rows)
        }}
      />
    </>
  )
}

function PriceListProductPicker({ id, priceListId, drafts, disabled, onClose, onAdd }: {
  id: string
  priceListId: string
  drafts: Record<string, Draft>
  disabled: boolean
  onClose: () => void
  onAdd: (items: PriceListItemOption[]) => void
}) {
  const [text, setText] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [categories, setCategories] = useState<CatalogCategory[]>([])
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Record<string, PriceListItemOption>>({})
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; data: Paged<PriceListItemOption> | null }>()
  const search = text.trim()
  const key = JSON.stringify([search, categoryId, page, revision])
  const loading = result?.key !== key
  const data = loading ? null : result.data
  const items = data?.items.filter(item => !drafts[keyOf(item)]) ?? []
  const chosen = Object.values(selected)

  useEffect(() => {
    let active = true
    catalogApi.getCategories().then(tree => {
      if (active) setCategories(flattenCatalogCategories(tree))
    }).catch(() => {})
    return () => { active = false }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(async () => {
      try {
        const products = await catalogApi.getStoreProducts({ search: search || undefined, categoryId: categoryId || undefined,
          page, pageSize: PAGE_SIZE }, signal)
        if (signal.aborted) return
        if (page > Math.max(1, products.totalPages)) {
          setPage(Math.max(1, products.totalPages))
          return
        }
        const options = await Promise.all(products.items.map(product => priceListsApi.getItemOptions(priceListId, product.id, signal)))
        if (!signal.aborted) setResult({ key, data: { ...products, items: options.flat() } })
      } catch {
        if (!signal.aborted) setResult({ key, data: null })
      }
    }, search ? 250 : 0)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [key, categoryId, page, priceListId, search])

  const toggleItem = (item: PriceListItemOption) => setSelected(previous => {
    const itemKey = keyOf(item)
    const next = { ...previous }
    if (next[itemKey]) delete next[itemKey]
    else next[itemKey] = item
    return next
  })

  return (
    <section id={id} aria-labelledby={`${id}-title`} className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-3 sm:p-4"
      onKeyDown={event => {
        if (event.key !== 'Escape' || disabled) return
        event.stopPropagation()
        onClose()
      }}>
      <header className="flex items-start justify-between gap-3">
        <div>
          <h3 id={`${id}-title`} className="font-semibold">Thêm sản phẩm vào bảng giá</h3>
          <p className="mt-1 text-sm text-on-surface-variant">Chọn sản phẩm và quy cách cần áp dụng bảng giá.</p>
        </div>
        <button type="button" aria-label="Thu gọn phần thêm sản phẩm" onClick={onClose} disabled={disabled}
          className="shrink-0 rounded-lg p-2 text-on-surface-variant hover:bg-surface-container"><X size={16} aria-hidden="true" /></button>
      </header>
      <div className="grid gap-2 border-t border-outline-variant pt-3 sm:grid-cols-2">
        <Select aria-label="Danh mục sản phẩm" value={categoryId} disabled={disabled}
          onChange={event => { setCategoryId(event.target.value); setPage(1) }}
          className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 pr-9 text-sm">
          <option value="">Tất cả danh mục</option>
          {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
        </Select>
        <SearchInput value={text} placeholder="Tìm theo mã hoặc tên sản phẩm..." className="relative min-w-0"
          onChange={value => { setText(value); setPage(1) }} />
      </div>
      <div className="flex items-center justify-between gap-2 text-sm text-on-surface-variant">
        <p aria-live="polite">Đã chọn {chosen.length} quy cách</p>
        <button type="button" disabled={!chosen.length || disabled} onClick={() => setSelected({})}
          className="rounded px-2 py-1 font-semibold hover:text-on-surface disabled:opacity-50">Bỏ chọn tất cả</button>
      </div>
      {loading && <p role="status" className="py-2 text-sm text-on-surface-variant">Đang tải quy cách...</p>}
      {!loading && !data && <p role="alert" className="py-2 text-sm text-rose-700">Không tải được quy cách.{' '}
        <button type="button" onClick={() => setRevision(value => value + 1)} className="font-semibold underline">Thử lại</button>
      </p>}
      {data && <>
        <div className="max-h-64 overflow-auto overscroll-contain rounded-lg border border-outline-variant bg-surface-container-lowest">
          <table aria-label="Quy cách có thể thêm" className="w-full table-fixed text-sm">
            <thead className="sticky top-0 z-10 bg-surface-container-low text-left text-xs">
              <tr>
                <th scope="col" className="px-3 py-2">Sản phẩm / Quy cách</th>
                <th scope="col" className="w-[20%] px-2 py-2 text-right">Giá vốn BQ</th>
                <th scope="col" className="w-[23%] px-2 py-2 text-right">Giá mặc định</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/60">
              {items.length === 0 && <EmptyTableRow colSpan={3} message="Không có quy cách phù hợp để thêm." />}
              {items.map(item => <tr key={keyOf(item)} className={selected[keyOf(item)] ? 'bg-emerald-50' : 'hover:bg-surface-container-low'}>
                <td className="px-3 py-2">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input type="checkbox" checked={Boolean(selected[keyOf(item)])} disabled={disabled}
                      onChange={() => toggleItem(item)} className="size-4 shrink-0 accent-emerald-600" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <span className="block font-medium">{item.productName}</span>
                      <span className="block text-xs text-on-surface-variant">{item.packagingName ?? 'Đơn vị cơ sở'}{item.sku && ` · ${item.sku}`}</span>
                    </span>
                  </label>
                </td>
                <td className="px-2 py-2 text-right tabular-nums [overflow-wrap:anywhere]">{item.averageCost == null ? '—' : formatCurrency(item.averageCost)}</td>
                <td className="px-2 py-2 text-right tabular-nums [overflow-wrap:anywhere]">{item.defaultSellingPrice == null ? '—' : formatCurrency(item.defaultSellingPrice)}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
        {data.totalPages > 1 && <ServerPagination page={page} pageSize={PAGE_SIZE} totalCount={data.totalCount}
          totalPages={data.totalPages} unitLabel="sản phẩm" onPageChange={setPage} />}
      </>}
      <p className="flex items-start gap-2 rounded-lg bg-surface-container px-3 py-2 text-xs text-on-surface-variant">
        <Info size={15} aria-hidden="true" className="shrink-0" />
        Giá bảng giá ban đầu lấy theo giá bán mặc định. Quy cách chưa có giá mặc định cần nhập giá trước khi lưu.
      </p>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-outline-variant pt-3">
        <button type="button" onClick={onClose} disabled={disabled} className="rounded-lg border border-outline-variant px-4 py-2 text-sm font-semibold">Hủy bỏ</button>
        <button type="button" onClick={() => onAdd(chosen)} disabled={!chosen.length || disabled}
          className="rounded-lg bg-primary-dark px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {chosen.length ? `Thêm ${chosen.length} quy cách` : 'Thêm quy cách'}
        </button>
      </div>
    </section>
  )
}
