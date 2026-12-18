import RowActionsMenu from '@/components/ui/RowActionsMenu'
import { useBusinessDataRefresh } from '@/hooks/useBusinessDataRefresh'
import ListToolbar from '@/components/ui/ListToolbar'
import PermissionAction from '@/components/auth/PermissionAction'
import BusinessReportCards from '@/features/agent/reports/BusinessReportCards'
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FileSpreadsheet, Plus } from 'lucide-react';
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { describeError } from '@/api/client';
import { goodsReceiptsApi, type GoodsReceiptListItem, type ReceiptStatus } from '@/api/goodsReceiptsApi';
import type { Paged } from '@/api/types';

import FilterSelect from '@/components/ui/FilterSelect'
import Pagination from '@/components/ui/Pagination'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import SectionTabs from '@/components/ui/SectionTabs'
import ReceiptProgressStatus from './ReceiptProgressStatus'
import ReceiptReturnsTab from './ReceiptReturnsTab'
import { formatVnd } from '@/utils/money';
import { formatDateTime } from '@/utils/units';
import CreateReceiptModal from './CreateReceiptModal'
import SupplierSelect from './SupplierSelect'
import { RECEIPTS_BASE, RECEIPT_STATUS_LABEL } from './receiptLabels';

const PAGE_SIZE = 10

export default function GoodsReceiptsPage() {
  usePageHeader({ title: 'Phiếu nhập hàng', subtitle: 'Tồn kho cập nhật khi phiếu nhập được xác nhận' })
  const { showToast } = useToast()
  const navigate = useNavigate()

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search)
  const [status, setStatus] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Paged<GoodsReceiptListItem> | null>(null)
  const [loading, setLoading] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)
  const [section, setSection] = useState<'receipts' | 'returns'>('receipts')
  const request = useRef(0)

  const load = useCallback(async () => {
    const id = ++request.current
    setLoading(true)
    try {
      const res = await goodsReceiptsApi.list({
        status: (status || undefined) as ReceiptStatus | undefined,
        supplierId: supplierId || undefined,
        search: debouncedSearch.trim() || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
      if (id === request.current) setData(res)
    } catch (err) {
      if (id === request.current) showToast(describeError(err, 'Không tải được danh sách phiếu nhập'), 'error')
    } finally {
      if (id === request.current) setLoading(false)
    }
  }, [status, supplierId, debouncedSearch, page, showToast])

  useEffect(() => {
    load()
  }, [load])

  useBusinessDataRefresh(load, ['inventory', 'notifications'])

  const items = data?.items ?? []

  return (
    <div className="max-w-[1600px] mx-auto flex flex-col gap-space-lg p-space-md">
      <SectionTabs label="Nhập hàng và trả hàng" active={section} onChange={setSection}
        items={[{id: 'receipts', label: 'Phiếu nhập hàng'}, {id: 'returns', label: 'Trả hàng & Giao bù'}]} />
      {section === 'returns' ? <ReceiptReturnsTab onChanged={load} /> : <>
      <BusinessReportCards kind="purchases" searchResult={{ count: data?.totalCount ?? 0, unit: 'phiếu nhập' }} />
      <ListToolbar search={{ value: search, onChange: (v) => {
              setSearch(v)
              setPage(1)
            }, placeholder: "Tìm theo mã phiếu hoặc số hóa đơn..." }} onClear={() => { setSearch(''); setStatus(''); setSupplierId(''); setPage(1) }} actions={<><Link
            to={`${RECEIPTS_BASE}/import`}
            className="inline-flex items-center gap-2 h-11 px-4 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium shadow-sm"
          >
            <FileSpreadsheet size={16} /> Nhập từ Excel
          </Link>
<PermissionAction codes={["GOODS_RECEIPTS.CREATE"]}><button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 h-11 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium shadow-sm"
          >
            <Plus size={16} /> Tạo phiếu nhập
          </button></PermissionAction></>}>
<FilterSelect
            label="Trạng thái"
            value={status}
            onChange={(v) => {
              setStatus(v)
              setPage(1)
            }}
            options={[{ value: '', label: 'Tất cả trạng thái' }, ...(Object.keys(RECEIPT_STATUS_LABEL) as ReceiptStatus[]).map((s) => ({ value: s, label: RECEIPT_STATUS_LABEL[s] }))]}
          />
<div className="agrisage-filter relative" data-label-placement="inside">
  <label className="agrisage-filter-caption" htmlFor="receipt-supplier-filter">Nhà cung cấp</label>
  <SupplierSelect
              id="receipt-supplier-filter"
              value={supplierId}
              onChange={(v) => {
                setSupplierId(v)
                setPage(1)
              }}
              activeOnly={false}
              emptyLabel="Tất cả nhà cung cấp"
              className="appearance-none pr-9"
            />
  </div>
      </ListToolbar>

      <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-surface-container-low text-xs text-on-surface-variant uppercase tracking-wider border-b border-outline-variant">
              <tr>
                <th className="py-3 px-4 font-medium">Mã phiếu</th>
                <th className="py-3 px-3 font-medium">Nhà cung cấp</th>
                <th className="py-3 px-3 font-medium">Số hóa đơn</th>
                <th className="py-3 px-3 font-medium">Ngày nhập</th>
                <th className="py-3 px-3 font-medium text-center">Số dòng</th>
                <th className="py-3 px-3 font-medium text-right">Tổng tiền</th>
                <th className="py-3 px-4 font-medium text-center">Trạng thái</th>
              <th scope="col" className="py-3 px-4 w-16 text-right font-medium">Thao tác</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/50 text-sm">
              {loading && items.length === 0 ? (
                <EmptyTableRow colSpan={8} message="Đang tải..." className="text-slate-500 animate-pulse" />
              ) : items.length === 0 ? (
                <EmptyTableRow colSpan={8} message="Chưa có phiếu nhập nào." />
              ) : (
                items.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-container-low transition-colors cursor-pointer" onClick={() => navigate(`${RECEIPTS_BASE}/${r.id}`)}>
                    <td className="py-3 px-4 font-mono text-xs font-semibold">{r.receiptNumber}</td>
                    <td className="py-3 px-3">{r.supplierName}</td>
                    <td className="py-3 px-3 font-mono text-xs">{r.supplierInvoiceNumber ?? '-'}</td>
                    <td className="py-3 px-3 whitespace-nowrap">{formatDateTime(r.receivedAt)}</td>
                    <td className="py-3 px-3 text-center tabular-nums">{r.itemCount}</td>
                    <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(r.totalAmount)}</td>
                    <td className="py-3 px-4 text-center">
                      <ReceiptProgressStatus receipt={r} />
                    </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap"><RowActionsMenu triggerLabel={`Thao tác phiếu ${r.receiptNumber}`} actions={[{ label: 'Xem chi tiết', icon: 'visibility', onClick: () => navigate(`${RECEIPTS_BASE}/${r.id}`) }]} /></td>
                </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={page}
          totalPages={data?.totalPages ?? 1}
          startIndex={(page - 1) * PAGE_SIZE}
          endIndex={Math.min(page * PAGE_SIZE, data?.totalCount ?? 0)}
          totalCount={data?.totalCount ?? 0}
          unitLabel="phiếu nhập"
          goPrev={() => setPage((p) => Math.max(1, p - 1))}
          goNext={() => setPage((p) => Math.min(data?.totalPages ?? 1, p + 1))}
          setPage={setPage}
        />
      </div>

      </>}
      {createOpen ? (
        <CreateReceiptModal
          onClose={() => setCreateOpen(false)}
          onCreated={(id) => {
            setCreateOpen(false)
            navigate(`${RECEIPTS_BASE}/${id}`)
          }}
        />
      ) : null}
    </div>
  )
}
