import SearchInput from '@/components/ui/SearchInput'
import { LIST_PAGE_SIZE } from '@/utils/pagination'
import ModalLayout from '@/components/ui/ModalLayout'
import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Loader2, Plus, Search, X } from 'lucide-react'
import DetailModal from '@/components/ui/DetailModal'
import ConfirmModal from '@/components/ui/ConfirmModal'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import ServerPagination from '@/components/ui/ServerPagination'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import { useToast } from '@/context/ToastContext'
import { priceListsApi, type PriceList, type PriceListItem, type PriceListItemInput, type PriceListItemOption } from '@/api/priceListsApi'
import { catalogApi, type StoreProductRef } from '@/api/catalogApi'
import type { Paged } from '@/api/types'
import { describeApiError, rowErrors } from '@/utils/apiError'
import { formatDay } from '@/utils/creditLabels'

type Line = PriceListItemOption & Partial<Pick<PriceListItem, 'id' | 'sellingPrice'>>
type Draft = { line: Line; price: string }
type SaveLine = { key: string; input: PriceListItemInput }

const PAGE_SIZE = LIST_PAGE_SIZE
const keyOf = (line: Line) => `${line.storeProductId}:${line.productPackagingId}`
const parsePrice = (text: string) => /^\d+(?:[.,]\d{1,2})?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : NaN
const cents = (price: number) => Math.round(price * 100)
const money = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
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
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [revision, setRevision] = useState(0)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [confirmation, setConfirmation] = useState<{ rows: SaveLine[]; count: number } | null>(null)
  const loadKey = JSON.stringify([list.id, page, debouncedSearch, revision])
  const loading = result?.key !== loadKey
  const data = loading ? null : result.data
  const loadError = !loading && !data

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPage(1)
    }, 350)
    return () => clearTimeout(timeout)
  }, [search])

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
    if (saving || adding) return
    if (Object.keys(drafts).length && !window.confirm('Còn giá chưa lưu. Đóng và bỏ thay đổi?')) return
    onClose()
  }

  const addProduct = async (product: StoreProductRef) => {
    if (!canEdit || adding) return
    setAdding(true)
    try {
      const options = await priceListsApi.getItemOptions(list.id, product.id)
      if (!options.length) {
        showToast('Không có quy cách bán đang hoạt động để thêm vào bảng giá.', 'info')
        return
      }
      setDrafts(previous => {
        const next = { ...previous }
        for (const line of options) {
          const key = keyOf(line)
          if (!next[key]) next[key] = { line, price: '' }
        }
        return next
      })
      setPickerOpen(false)
    } catch (err) {
      showToast(describeApiError(err, 'Không tải được quy cách của sản phẩm'), 'error')
    } finally {
      setAdding(false)
    }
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
  const isBelowCost = (line: Line, price: number) => line.averageCost != null && cents(price) < cents(line.averageCost)

  const save = () => {
    if (!canEdit || saving || adding || !readyDrafts.length) return
    if (readyDrafts.length > 500) {
      showToast('Mỗi lần lưu tối đa 500 giá', 'error')
      return
    }
    const invalid: Record<string, string> = {}
    const rows = readyDrafts.map(draft => {
      const key = keyOf(draft.line)
      const line = currentLines.get(key) ?? draft.line
      const price = parsePrice(draft.price)
      if (!(price > 0) || !Number.isSafeInteger(cents(price))) invalid[key] = 'Nhập giá hợp lệ lớn hơn 0, tối đa 2 chữ số thập phân.'
      return { key, input: {
        storeProductId: line.storeProductId, productPackagingId: line.productPackagingId,
        sellingPrice: price, confirmBelowCost: isBelowCost(line, price) || Boolean(errors[key]?.includes(needsConfirmation)),
      } }
    })
    if (Object.keys(invalid).length) {
      setErrors(previous => ({ ...previous, ...invalid }))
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
  const columns = 3 + (canEdit ? 3 : 0) + (showActions ? 1 : 0)

  return (
    <>
      <DetailModal open title="Chi tiết bảng giá" onClose={close} busy={saving || adding} widthClassName="max-w-4xl">
        <ModalLayout header={<div>
          <h2 className="text-lg font-semibold">Chi tiết bảng giá</h2>
          <p className="mt-2 text-sm font-semibold">{list.name} · {list.code}</p>
          <p className="mt-1 text-sm text-on-surface-variant">Hiệu lực {formatDay(list.effectiveFrom)} – {list.effectiveTo ? formatDay(list.effectiveTo) : 'Không giới hạn'}</p>
        </div>} bodyClassName="space-y-4" footer={
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={close} disabled={saving || adding} className="rounded-lg border border-outline-variant px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {canEdit ? 'Hủy bỏ' : 'Đóng'}
            </button>
            {canEdit && <button type="button" onClick={save} disabled={saving || adding || !readyDrafts.length}
              className="inline-flex items-center gap-2 rounded-lg bg-primary-dark px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {saving && <Loader2 size={16} className="animate-spin" />}
              Lưu thay đổi{readyDrafts.length > 0 ? ` (${readyDrafts.length})` : ''}
            </button>}
          </div>
        }>
          <div className="flex flex-wrap items-center gap-2.5">
            <SearchInput value={search} onChange={setSearch} placeholder="Tìm sản phẩm hoặc quy cách trong bảng giá..."
              className="relative min-w-0 flex-1 basis-52" />
            {search && <button type="button" aria-label="Xóa tìm kiếm" onClick={() => setSearch('')}
              className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container">
              <X size={16} aria-hidden="true" />
            </button>}
            {canEdit && <button type="button" disabled={saving || adding} aria-expanded={pickerOpen} onClick={() => setPickerOpen(open => !open)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-dark px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
              <Plus size={16} aria-hidden="true" /> Thêm sản phẩm
            </button>}
          </div>
          {pickerOpen && <StoreProductPicker onPick={product => void addProduct(product)} />}
          {addedLines.length > 0 && <p className="text-xs text-on-surface-variant">Nhập giá cho các quy cách mới cần thêm. Dòng mới để trống sẽ không được lưu.</p>}
          <div className="rounded-xl border border-outline-variant">
              <table role="table" className="w-full table-fixed text-sm max-md:block">
                <thead role="rowgroup" className="bg-surface-container-low text-left text-xs text-on-surface-variant max-md:sr-only">
                  <tr role="row" className="[&_th]:whitespace-normal">
                    <th role="columnheader" scope="col" className="w-[28%] px-3 py-3">Sản phẩm · Quy cách</th>
                    {canEdit && <th role="columnheader" scope="col" className="px-3 py-3 text-right">Giá vốn bình quân</th>}
                    <th role="columnheader" scope="col" className="px-3 py-3 text-right">Giá mặc định</th>
                    <th role="columnheader" scope="col" className="w-[17%] px-3 py-3 text-right">Giá bảng giá</th>
                    {canEdit && <><th role="columnheader" scope="col" className="px-3 py-3 text-right">Lãi gộp</th><th role="columnheader" scope="col" className="w-[10%] px-3 py-3 text-right">Biên LN</th></>}
                    {showActions && <th role="columnheader" scope="col" className="w-16 px-2 py-3 text-right">Thao tác</th>}
                  </tr>
                </thead>
                <tbody role="rowgroup" className="divide-y divide-outline-variant/60 max-md:block">
                  {visibleLines.length === 0 && <EmptyTableRow className="text-on-surface-variant max-md:block" colSpan={columns} message={loading ? 'Đang tải giá...' : loadError ? 'Không tải được bảng giá.' : debouncedSearch ? 'Không tìm thấy sản phẩm hoặc quy cách phù hợp.' : 'Bảng giá chưa có mặt hàng.'} />}
                  {visibleLines.map(line => {
                    const key = keyOf(line)
                    const price = priceOf(line)
                    const profit = line.averageCost != null && price > 0 ? (cents(price) - cents(line.averageCost)) / 100 : null
                    const tone = profit == null ? 'text-on-surface-variant' : profit < 0 ? 'text-rose-700' : profit === 0 ? 'text-amber-800' : 'text-emerald-700'
                    return (
                      <tr key={key} role="row" className={`max-md:grid max-md:grid-cols-[repeat(2,minmax(0,1fr))] max-md:py-1 ${drafts[key] ? 'bg-surface-container-low' : ''}`}>
                        <td role="cell" className="min-w-0 px-3 py-2 [overflow-wrap:anywhere] max-md:col-span-2 max-md:block">
                          <div className="font-semibold">{line.productName}</div>
                          <div className="text-xs text-on-surface-variant">{line.packagingName ?? 'Đơn vị cơ sở'}{line.sku ? ` · ${line.sku}` : ''}{!line.id && ' · Chưa lưu'}</div>
                          {errors[key] && <p className="mt-1 text-xs text-rose-700">{errors[key]}</p>}
                        </td>
                        {canEdit && <td role="cell" className={metricCell}>
                          <MobileColumnLabel>Giá vốn bình quân</MobileColumnLabel>
                          {line.averageCost == null ? <span className="text-xs text-on-surface-variant">Chưa có giá vốn</span> : money.format(line.averageCost)}
                        </td>}
                        <td role="cell" className={metricCell}>
                          <MobileColumnLabel>Giá mặc định</MobileColumnLabel>
                          {line.defaultSellingPrice == null ? '—' : money.format(line.defaultSellingPrice)}
                        </td>
                        <td role="cell" className={metricCell}>
                          <MobileColumnLabel>Giá bảng giá</MobileColumnLabel>
                          {canEdit ? <input
                            aria-label={`Giá ${line.productName} ${line.packagingName ?? ''}`}
                            aria-invalid={Boolean(errors[key])} inputMode="decimal" disabled={saving}
                            className="h-9 w-full min-w-0 max-w-36 rounded-lg border border-outline-variant px-2 text-right tabular-nums"
                            value={drafts[key]?.price ?? line.sellingPrice ?? ''} onChange={event => updatePrice(line, event.target.value)}
                          /> : money.format(line.sellingPrice ?? 0)}
                        </td>
                        {canEdit && <>
                          <td role="cell" className={`${metricCell} ${tone}`}>
                            <MobileColumnLabel>Lãi gộp</MobileColumnLabel>
                            {profit == null ? '—' : money.format(profit)}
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
            {data && data.totalPages > 1 && <ServerPagination page={page} pageSize={PAGE_SIZE} totalCount={data.totalCount} totalPages={data.totalPages} unitLabel="mặt hàng" onPageChange={setPage} />}
          </div>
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

/** Search-as-you-type over the store's active products to add their packagings to the list. */
function StoreProductPicker({ onPick }: { onPick: (p: StoreProductRef) => void }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [results, setResults] = useState<StoreProductRef[]>([])
  const [loading, setLoading] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    const t = setTimeout(() => {
      setLoading(true)
      catalogApi
        .getStoreProducts({ search: text.trim() || undefined, pageSize: 8 })
        .then((res) => alive && setResults(res.items))
        .catch(() => alive && setResults([]))
        .finally(() => alive && setLoading(false))
    }, 250)
    return () => {
      alive = false
      clearTimeout(t)
    }
  }, [text, open])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  return (
    <div ref={box} className="relative sm:w-80">
      <div className="relative">
        <Plus size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-emerald-700" />
        <input
          aria-label="Thêm sản phẩm vào bảng giá"
          className="w-full h-10 pl-9 pr-9 rounded-lg border border-emerald-300 bg-white text-sm placeholder:text-slate-500 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500"
          placeholder="Thêm sản phẩm..."
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(true)
          }}
        />
        {loading ? <Loader2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-slate-400" /> : <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />}
      </div>
      {open && (
        <div className="absolute z-10 mt-1 w-full rounded-lg border border-slate-200 bg-white shadow-lg max-h-72 overflow-y-auto">
          {results.length === 0 ? (
            <div className="px-3 py-3 text-sm text-slate-500">{loading ? 'Đang tìm...' : 'Không tìm thấy sản phẩm'}</div>
          ) : (
            results.map((p) => (
              <button
                key={p.id}
                type="button"
                className="w-full text-left px-3 py-2 hover:bg-slate-50"
                onClick={() => {
                  onPick(p)
                  setOpen(false)
                  setText('')
                }}
              >
                <div className="text-sm font-medium text-slate-900">{p.name}</div>
                <div className="text-xs text-slate-500">{p.sku}{p.isSellable ? '' : ' · đang ngừng bán'}</div>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
