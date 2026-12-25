import { customerGroupsApi, type CustomerGroupResponse } from '@/api/customerGroupsApi'
import { usePermission } from '@/context/PermissionContext'
import { allOptions } from '@/utils/allOptions'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import { LIST_PAGE_SIZE } from '@/utils/pagination';
import PermissionAction from '@/components/auth/PermissionAction'
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus } from 'lucide-react'
import { useToast } from '@/context/ToastContext';
import { priceListsApi, type PriceList, type PriceListPage, type PriceListStatus } from '@/api/priceListsApi';

import EmptyTableRow from '@/components/ui/EmptyTableRow'
import StatusBadge from '@/components/ui/StatusBadge'
import ServerPagination from '@/components/ui/ServerPagination'
import PromptModal, { type PromptField } from '@/components/ui/PromptModal';
import { describeApiError } from '@/utils/apiError';
import { formatDay, todayVn, useCanManage } from '@/utils/creditLabels';
import PriceListItemsModal from './PriceListItemsModal'
import ListReportCards from '@/features/agent/reports/ListReportCards'

const PAGE_SIZE = LIST_PAGE_SIZE

const STATUS: Record<PriceListStatus, { label: string; className: string }> = {
  DRAFT: { label: 'Nháp', className: 'bg-amber-50 text-amber-800 border border-amber-200' },
  ACTIVE: { label: 'Đang áp dụng', className: 'bg-emerald-50 text-emerald-800 border border-emerald-200' },
  INACTIVE: { label: 'Ngưng áp dụng', className: 'bg-slate-100 text-slate-600 border border-slate-200' },
}

const EFFECTIVE_STATUS = {
  ...STATUS,
  SCHEDULED: { label: 'Sắp áp dụng', className: 'bg-blue-50 text-blue-800 border border-blue-200' },
  EXPIRED: { label: 'Hết hiệu lực', className: 'bg-slate-100 text-slate-600 border border-slate-200' },
}

type FormState = { list: PriceList | null } | null

// FE_GUIDE_FLOW_1 §M12 — the store owner (and admin) maintain price lists; sales staff only look prices up.
export default function PriceListsPage() {
  const { has } = usePermission()
  const canLink = has('CUSTOMER_GROUPS.READ') && has('CUSTOMER_GROUPS.UPDATE')
  const [linkList, setLinkList] = useState<PriceList | null>(null)
  const canManage = useCanManage(["PRICING.CREATE", "PRICING.UPDATE", "PRICING.DELETE", "PRICING.ACTIVATE", "PRICING.DEACTIVATE"])
  const canEditPrices = useCanManage(['PRICING.UPDATE'])
  const canDeletePrices = useCanManage(['PRICING.DELETE'])
  const { showToast } = useToast()

  const [data, setData] = useState<PriceListPage | null>(null)
  const loadRequest = useRef(0)
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState(false)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [status, setStatus] = useState('')
  const [hasWalkInDefault, setHasWalkInDefault] = useState(true)

  const [form, setForm] = useState<FormState>(null)
  const [saving, setSaving] = useState(false)
  const [itemsOf, setItemsOf] = useState<PriceList | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])

  const load = async () => {
    const request = ++loadRequest.current
    setLoading(true)
    setListError(false)
    try {
      const [lists, walkIn] = await Promise.all([
        priceListsApi.getPriceLists({ search: debouncedSearch || undefined, status: status || undefined, page, pageSize: PAGE_SIZE }),
        priceListsApi.getPriceLists({ isWalkInDefault: true, status: 'ACTIVE', pageSize: 1 }),
      ])
      if (request !== loadRequest.current) return
      setData(lists)
      setHasWalkInDefault(walkIn.items.some(list => (list.effectiveStatus ?? list.status) === 'ACTIVE'))
    } catch (err) {
      if (request === loadRequest.current) {
        showToast(describeApiError(err, 'Không tải được danh sách bảng giá'), 'error')
        setListError(true)
      }
    } finally {
      if (request === loadRequest.current) setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedSearch, status])

  const changeFilter = (apply: () => void) => {
    apply()
    setPage(1)
  }

  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action()
      showToast(success, 'success')
      await load()
    } catch (err) {
      showToast(describeApiError(err), 'error')
    }
  }

  const submitForm = async (values: Record<string, string>) => {
    if (!form) return
    if (values.effectiveTo && values.effectiveTo < values.effectiveFrom) {
      showToast('Ngày kết thúc phải sau ngày bắt đầu', 'error')
      return
    }
    const body = {
      name: values.name.trim(),
      effectiveFrom: values.effectiveFrom,
      effectiveTo: values.effectiveTo || null,
      isWalkInDefault: values.isWalkInDefault === 'true',
      description: values.description.trim() || null,
    }
    setSaving(true)
    try {
      if (form.list) {
        await priceListsApi.update(form.list.id, body)
        showToast('Đã cập nhật bảng giá', 'success')
      } else {
        const created = await priceListsApi.create(body)
        showToast('Đã tạo bảng giá nháp. Hãy nhập giá rồi kích hoạt.', 'success')
        setItemsOf(created)
      }
      setForm(null)
      await load()
    } catch (err) {
      showToast(describeApiError(err), 'error')
    } finally {
      setSaving(false)
    }
  }

  const formFields: PromptField[] = [
    { key: 'name', label: 'Tên bảng giá', required: true, placeholder: 'VD: Giá bán lẻ vụ Đông Xuân' },
    { key: 'effectiveFrom', label: 'Áp dụng từ ngày', type: 'date', required: true },
    { key: 'effectiveTo', label: 'Đến ngày', type: 'date', hint: 'Để trống nếu không giới hạn.' },
    {
      key: 'isWalkInDefault',
      label: 'Dùng cho khách lẻ',
      type: 'select',
      required: true,
      options: [
        { value: 'false', label: 'Không — gắn nhóm sau khi tạo' },
        { value: 'true', label: 'Có — bảng giá mặc định cho khách lẻ' },
      ],
      hint: 'Chỉ một bảng giá khách lẻ được áp dụng cùng lúc.',
    },
    { key: 'description', label: 'Mô tả', type: 'textarea' },
  ]

  const items = data?.items ?? []

  return (
    <div className="flex min-w-0 flex-col gap-space-lg">
      <ListReportCards title="Tổng hợp bảng giá" totalLabel="Tổng bảng giá" totalCount={data?.totalCount ?? null} unit="bảng giá" loading={loading} error={listError} metrics={[
        { label: 'Bảng giá nháp', value: data?.summary?.draft ?? null, note: 'Toàn bộ kết quả theo bộ lọc' },
        { label: 'Đang áp dụng', value: data?.summary?.active ?? null, note: 'Toàn bộ kết quả theo bộ lọc' },
        { label: 'Ngưng áp dụng', value: data?.summary?.inactive ?? null, note: 'Toàn bộ kết quả theo bộ lọc' },
      ]} />
      {!loading && !hasWalkInDefault && (
        <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-900">
          <AlertTriangle size={20} className="shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold">Chưa có bảng giá khách lẻ đang áp dụng</p>
            <p className="mt-0.5">
              Mọi đơn bán tại quầy sẽ bị từ chối cho tới khi có một bảng giá khách lẻ được kích hoạt.
              {!canManage && ' Hãy báo chủ cửa hàng.'}
            </p>
          </div>
        </div>
      )}

      <ListToolbar search={{ value: search, onChange: (v) => changeFilter(() => setSearch(v)), placeholder: "Tìm theo mã hoặc tên bảng giá..." }} onClear={() => { setSearch(''); setStatus(''); setPage(1) }} actions={<>{canManage && (
            <PermissionAction codes={["PRICING.CREATE"]}><button type="button" className="h-9 px-4 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 flex items-center gap-1.5" onClick={() => setForm({ list: null })}>
              <Plus size={16} /> Tạo bảng giá
            </button></PermissionAction>
          )}</>}>
        <FilterSelect label="Trạng thái" value={status} onChange={value => changeFilter(() => setStatus(value))} options={[{ value: '', label: 'Mọi trạng thái' }, ...Object.entries(STATUS).map(([value, item]) => ({ value, label: item.label }))]} />
      </ListToolbar>

      <div className="bg-white rounded-xl shadow-sm border border-slate-100 flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead>
              <tr className="border-b border-slate-100 text-slate-900 text-[13px] font-bold">
                <th className="py-3 px-4" scope="col">Bảng giá</th>
                <th className="py-3 px-3" scope="col">Hiệu lực</th>
                <th className="py-3 px-3" scope="col">Áp dụng cho</th>
                <th className="py-3 px-3 text-right" scope="col">Số mặt hàng</th>
                <th className="py-3 px-3 text-center" scope="col">Trạng thái</th>
                <th className="py-3 px-4 text-right" scope="col">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 text-sm text-slate-900">
              {loading && !data ? (
                <EmptyTableRow colSpan={6} message="Đang tải dữ liệu..." />
              ) : items.length === 0 ? (
                <EmptyTableRow colSpan={6} message="Không tìm thấy bảng giá nào." />
              ) : (
                items.map((list) => (
                  <tr key={list.id} className="hover:bg-slate-50 transition-colors cursor-pointer" onClick={() => setItemsOf(list)}>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{list.name}</div>
                      <div className="text-xs text-slate-500 mt-0.5 font-mono">{list.code}</div>
                      {list.description && <div className="text-xs text-slate-500 mt-0.5 line-clamp-1">{list.description}</div>}
                    </td>
                    <td className="py-3.5 px-3 text-slate-700 whitespace-nowrap">
                      {formatDay(list.effectiveFrom)} → {list.effectiveTo ? formatDay(list.effectiveTo) : 'không giới hạn'}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="flex flex-wrap gap-1">
                        {list.isWalkInDefault && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 text-xs font-medium">
                            <CheckCircle2 size={12} /> Khách lẻ
                          </span>
                        )}
                        {list.groups?.map((g) => (
                          <span key={g.id} className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-xs">{g.name}</span>
                        ))}
                        {!list.isWalkInDefault && !list.groups?.length && <span className="text-xs text-slate-400">Chưa gắn nhóm</span>}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right tabular-nums">{list.itemCount}</td>
                    <td className="py-3.5 px-3 text-center">
                      <StatusBadge label={EFFECTIVE_STATUS[list.effectiveStatus ?? list.status].label} className={EFFECTIVE_STATUS[list.effectiveStatus ?? list.status].className} />
                    </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap"><RowActionsMenu triggerLabel={`Thao tác bảng giá ${list.code}`} actions={[
                          { label: 'Xem bảng giá', icon: 'visibility', onClick: () => setItemsOf(list) },
                          ...(canLink && list.status !== 'INACTIVE' && list.effectiveStatus !== 'EXPIRED' ? [
                            { label: 'Gắn nhóm khách hàng', icon: 'group_add', onClick: () => setLinkList(list) },
                          ] : []),
                          { label: 'Sửa thông tin', icon: 'edit', permissionCodes: ['PRICING.UPDATE'], onClick: () => setForm({ list }) },
                          { label: list.status === 'ACTIVE' ? 'Ngưng áp dụng' : 'Kích hoạt', icon: list.status === 'ACTIVE' ? 'pause_circle' : 'play_circle', permissionCodes: [list.status === 'ACTIVE' ? 'PRICING.DEACTIVATE' : 'PRICING.ACTIVATE'], onClick: () => {
                            if (list.status === 'ACTIVE') {
                              const warn = list.isWalkInDefault ? '\nĐây là bảng giá khách lẻ: bán tại quầy sẽ bị từ chối cho tới khi kích hoạt bảng khác.' : ''
                              if (window.confirm(`Ngưng áp dụng bảng giá ${list.code}?${warn}`)) run(() => priceListsApi.deactivate(list.id), 'Đã ngưng áp dụng bảng giá')
                            } else {
                              if (list.itemCount === 0 && !window.confirm('Bảng giá chưa có giá nào. Vẫn kích hoạt?')) return
                              run(() => priceListsApi.activate(list.id), 'Đã kích hoạt bảng giá')
                            }
                          } },
                          ...(list.status === 'DRAFT' ? [{ label: 'Xóa bảng giá nháp', icon: 'delete', tone: 'danger' as const, permissionCodes: ['PRICING.DELETE'], onClick: () => { if (window.confirm(`Xóa bảng giá nháp ${list.code}?`)) run(() => priceListsApi.delete(list.id), 'Đã xóa bảng giá') } }] : []),
                        ]} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {data && (
          <ServerPagination page={page} pageSize={PAGE_SIZE} totalCount={data.totalCount} totalPages={data.totalPages} unitLabel="bảng giá" onPageChange={setPage} />
        )}
      </div>

      <PromptModal
        open={form !== null}
        title={form?.list ? `Sửa bảng giá ${form.list.code}` : 'Tạo bảng giá'}
        description={form?.list ? undefined : 'Bảng giá mới ở trạng thái nháp: nhập giá cho các quy cách rồi kích hoạt.'}
        fields={formFields}
        initialValues={
          form?.list
            ? {
                name: form.list.name,
                effectiveFrom: form.list.effectiveFrom.slice(0, 10),
                effectiveTo: form.list.effectiveTo?.slice(0, 10) ?? '',
                isWalkInDefault: String(form.list.isWalkInDefault),
                description: form.list.description ?? '',
              }
            : { effectiveFrom: todayVn(), isWalkInDefault: 'false' }
        }
        submitLabel={form?.list ? 'Lưu' : 'Tạo bảng giá'}
        loading={saving}
        onClose={() => setForm(null)}
        onSubmit={submitForm}
      />

      {canLink && linkList && <LinkGroupModal list={linkList} onClose={() => setLinkList(null)} onChanged={load} />}
      {itemsOf && <PriceListItemsModal key={itemsOf.id} list={itemsOf} canEdit={canEditPrices} canDelete={canDeletePrices}
        onClose={() => setItemsOf(null)} onChanged={load} />}
    </div>
  )
}

function LinkGroupModal({ list, onClose, onChanged }: { list: PriceList; onClose: () => void; onChanged: () => Promise<void> }) {
  const { showToast } = useToast()
  const [groups, setGroups] = useState<CustomerGroupResponse[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    allOptions(page => customerGroupsApi.getCustomerGroups({ page, pageSize: 100, isActive: true }))
      .then(rows => {
        if (active) setGroups(rows.filter(g => g.isActive && !list.groups?.some(link => link.id === g.id)))
      })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [list])

  const submit = async ({ groupId, effectiveFrom }: Record<string, string>) => {
    const group = groups?.find(g => g.id === groupId)
    if (!group || saving) return
    setSaving(true)
    try {
      await customerGroupsApi.setGroupPriceList(group.id, list.id, effectiveFrom || undefined)
      showToast('Đã gắn bảng giá cho ' + group.name, 'success')
      onClose()
      await onChanged()
    } catch (error) {
      showToast(describeApiError(error, 'Không gắn được bảng giá'), 'error')
      setSaving(false)
    }
  }

  return <PromptModal open title={'Gắn nhóm vào ' + list.name}
    description={list.status === 'DRAFT'
      ? 'Bảng giá nháp chưa dùng để bán hàng. Nếu thay bảng giá cũ trước khi kích hoạt, nhóm sẽ dùng giá khách lẻ nếu có.'
      : 'Liên kết mới sẽ thay bảng giá cũ của nhóm từ ngày đã chọn. Hạng tín dụng của nhóm được giữ nguyên.'}
    fields={[
      { key: 'groupId', label: 'Nhóm khách hàng', type: 'select', required: true,
        options: groups?.map(g => ({ value: g.id, label: g.code + ' — ' + g.name })),
        hint: failed ? 'Không tải được nhóm. Đóng và mở lại để thử lại.' : !groups ? 'Đang tải nhóm…' : !groups.length ? 'Không còn nhóm hoạt động nào để gắn.' : undefined,
        preview: id => {
          const group = groups?.find(g => g.id === id)
          return group && 'Bảng giá hiện tại: ' + (group.currentPriceList?.name ?? 'Khách lẻ') + ' · Hạng tín dụng: ' + (group.defaultCreditTier?.name ?? 'Chưa gắn')
        },
      },
      { key: 'effectiveFrom', label: 'Ngày bắt đầu liên kết', type: 'date', min: todayVn(), max: list.effectiveTo?.slice(0, 10),
        hint: 'Để trống hoặc chọn hôm nay để gắn ngay. Ngày tương lai bắt đầu lúc 07:00 giờ Việt Nam.' },
    ]}
    initialValues={{ effectiveFrom: list.effectiveStatus === 'SCHEDULED' ? list.effectiveFrom.slice(0, 10) : '' }}
    submitLabel="Gắn nhóm" loading={saving} onSubmit={submit} onClose={onClose} />
}
