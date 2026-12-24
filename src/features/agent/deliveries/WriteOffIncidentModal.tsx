import PermissionAction from '@/components/auth/PermissionAction'
import ModalLayout from '@/components/ui/ModalLayout'
import DetailModal from '@/components/ui/DetailModal'
import Select from '@/components/ui/Select'
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useToast } from '@/context/ToastContext'
import { ApiError } from '@/api/client'
import { deliveriesApi, type DeliveryIncident, type DeliveryResponse } from '@/api/deliveriesApi'
import { inventoryApi } from '@/api/inventoryApi'
import type { InventoryLot } from '@/api/types'
import { formatDate, openAllocationQuantity } from '@/utils/deliveryLabels'

interface WriteOffIncidentModalProps {
  delivery: DeliveryResponse
  incident: DeliveryIncident
  /** orderItemId → storeProductId, to list the product's lots. */
  storeProductIds: Record<string, string>
  onClose: () => void
  onSuccess: () => void
}

// FLOW_2 §8 write-off: the damaged goods leave stock (ADJUSTMENT_OUT, reason DAMAGED) and the incident is resolved in one
// step. A replacement lot takes the damaged quantity on the delivery; without one the same lot's free stock replaces the
// goods when it can, else the delivery is short until its lots are changed or it is cancelled.
export default function WriteOffIncidentModal({ delivery, incident, storeProductIds, onClose, onSuccess }: WriteOffIncidentModalProps) {
  const { showToast } = useToast()
  // Once the driver's goods are received back the slip is closed and its lots are released: the damaged goods are among
  // the released quantity, and sound goods go on a new slip.
  const received = !!delivery.stockReturnedAt
  const openAllocations = useMemo(
    () =>
      delivery.items.flatMap((item) =>
        item.allocations
          .map((allocation) => ({ item, allocation, open: received ? allocation.releasedBaseQuantity : openAllocationQuantity(allocation) }))
          .filter((o) => o.open > 0),
      ),
    [delivery, received],
  )

  const [allocationId, setAllocationId] = useState(incident.allocationId ?? openAllocations[0]?.allocation.id ?? '')
  const [quantity, setQuantity] = useState<number>(incident.affectedBaseQuantity ?? 0)
  const [replacementLotId, setReplacementLotId] = useState('')
  const [note, setNote] = useState('')
  const [lots, setLots] = useState<InventoryLot[]>([])
  const [loadingLots, setLoadingLots] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)

  const selected = openAllocations.find((o) => o.allocation.id === allocationId) ?? null
  const storeProductId = selected ? storeProductIds[selected.item.orderItemId] : undefined

  useEffect(() => {
    setReplacementLotId('')
    setLots([])
    if (!storeProductId) return
    let cancelled = false
    setLoadingLots(true)
    inventoryApi
      .getLots({ storeProductId, hasStock: true, pageSize: 100 })
      .then((data) => {
        if (!cancelled) setLots((data.items || []).filter((l) => !l.isExpired && l.status === 'ACTIVE'))
      })
      .catch(() => {
        if (!cancelled) setLots([])
      })
      .finally(() => {
        if (!cancelled) setLoadingLots(false)
      })
    return () => {
      cancelled = true
    }
  }, [storeProductId])

  const damagedLotId = selected?.allocation.inventoryLotId
  const sameLotFree = lots.find((l) => l.id === damagedLotId)?.quantityAvailable ?? 0
  const replacementLots = lots.filter((l) => l.id !== damagedLotId && l.quantityAvailable >= quantity)
  const validQuantity = !!selected && Number.isInteger(quantity) && quantity > 0 && quantity <= selected.open
  const onTheRoad = delivery.status === 'OUT_FOR_DELIVERY'
  // The API refuses when the order would keep no reserved goods at all. This page sees only the delivery, not the whole
  // order, so it warns instead of blocking.
  const leavesNothing =
    !received && !loadingLots && !replacementLotId && sameLotFree < quantity && delivery.items.every((i) => i.remainingBaseQuantity <= quantity)

  const outcome = !validQuantity || loadingLots
    ? null
    : received
    ? replacementLotId
      ? `Nếu đơn còn cần hàng: giữ ${quantity} đơn vị của lô ${lots.find((l) => l.id === replacementLotId)?.lotNumber ?? ''} thay hàng hỏng, rồi lập phiếu giao mới.`
      : sameLotFree >= quantity
        ? `Lô ${selected!.allocation.lotNumber ?? ''} còn ${sameLotFree} đơn vị rảnh. Nếu đơn còn cần hàng: dùng hàng lành cùng lô, lập phiếu giao mới.`
        : `Không có hàng thay: đơn không còn giữ ${quantity} đơn vị này. Chọn lô thay thế nếu khách vẫn cần hàng.`
    : replacementLotId
      ? `Lô ${lots.find((l) => l.id === replacementLotId)?.lotNumber ?? ''} sẽ thay ${quantity} đơn vị hàng hỏng trên phiếu giao.`
      : sameLotFree >= quantity
        ? `Lô ${selected!.allocation.lotNumber ?? ''} còn ${sameLotFree} đơn vị rảnh: lấy hàng lành cùng lô thay vào, phiếu giao giữ nguyên.`
        : `Không có hàng thay: ${quantity} đơn vị bị bỏ khỏi phiếu giao. Phiếu sẽ thiếu hàng, cần "Đổi lô" hoặc hủy phiếu trước khi giao tiếp.`

  const submit = async () => {
    if (!validQuantity || onTheRoad) return
    setIsProcessing(true)
    try {
      await deliveriesApi.writeOffIncident(delivery.id, incident.id, {
        // The incident's own lot and quantity are used by the API; send them only when it has none.
        allocationId: incident.allocationId ? null : allocationId,
        baseQuantity: incident.affectedBaseQuantity != null ? null : quantity,
        replacementLotId: replacementLotId || null,
        note: note.trim() || null,
      })
      showToast('Đã xuất hủy hàng hỏng và đóng sự cố', 'success')
      onSuccess()
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Lỗi xuất hủy hàng hỏng', 'error')
    } finally {
      setIsProcessing(false)
    }
  }

  return (
    <DetailModal open onClose={onClose}>
      <ModalLayout
        header={
          <div>
            <h3 className="font-bold text-slate-900">Xuất hủy hàng hỏng</h3>
            <p className="text-xs text-slate-600 mt-1">
              Tạo phiếu điều chỉnh kho (lý do: hàng hỏng) cho số hàng hỏng và đóng sự cố trong một bước.
            </p>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center justify-end gap-3">
            <button type="button" className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg" onClick={onClose}>
              Hủy
            </button>
            <PermissionAction codes={['DELIVERY_INCIDENTS.RESOLVE', 'STOCK_ADJUSTMENTS.CREATE']}>
              <button
                type="button"
                className="px-4 py-2 text-sm font-bold bg-rose-600 text-white hover:bg-rose-700 rounded-lg disabled:opacity-50"
                onClick={submit}
                disabled={isProcessing || !validQuantity || onTheRoad}
              >
                {isProcessing ? 'Đang xử lý...' : 'Xác nhận xuất hủy'}
              </button>
            </PermissionAction>
          </div>
        }
      >
        <div className="p-4 space-y-4 text-sm">
          {onTheRoad && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 flex gap-1.5">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              Hàng còn trên xe: chờ tài xế kết thúc lần giao (hàng hỏng mang về) rồi mới xuất hủy.
            </p>
          )}

          <div>
            <label htmlFor="write-off-allocation" className="text-sm font-medium text-slate-700 block mb-1">Lô hàng hỏng</label>
            {incident.allocationId ? (
              <div className="text-slate-800">
                {selected
                  ? `${selected.item.productName} · Lô ${selected.allocation.lotNumber ?? '--'} (HSD ${formatDate(selected.allocation.expiryDate)}) · ${received ? 'đã nhận về kho' : 'còn trên phiếu'} ${selected.open}`
                  : 'Lô của sự cố không còn hàng chưa giao trên phiếu này.'}
              </div>
            ) : (
              <Select
                id="write-off-allocation"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
                value={allocationId}
                onChange={(e) => setAllocationId(e.target.value)}
              >
                {openAllocations.map(({ item, allocation, open }) => (
                  <option key={allocation.id} value={allocation.id}>
                    {item.productName} · Lô {allocation.lotNumber ?? '--'} · còn {open}
                  </option>
                ))}
              </Select>
            )}
          </div>

          <div>
            <label htmlFor="write-off-quantity" className="text-sm font-medium text-slate-700 block mb-1">
              Số lượng hỏng (đơn vị cơ sở)
            </label>
            {incident.affectedBaseQuantity != null ? (
              <div className="text-slate-800">{incident.affectedBaseQuantity}</div>
            ) : (
              <input
                id="write-off-quantity"
                type="number"
                min={1}
                max={selected?.open}
                className="w-40 h-10 px-3 rounded-lg border border-slate-300 text-sm"
                value={quantity || ''}
                onChange={(e) => setQuantity(Math.floor(Number(e.target.value) || 0))}
              />
            )}
            {selected && !validQuantity && (
              <p className="text-xs text-rose-600 mt-1">Số lượng phải từ 1 đến {selected.open}.</p>
            )}
          </div>

          <div>
            <label htmlFor="write-off-replacement" className="text-sm font-medium text-slate-700 block mb-1">Lô thay thế</label>
            <Select
              id="write-off-replacement"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              value={replacementLotId}
              onChange={(e) => setReplacementLotId(e.target.value)}
              disabled={loadingLots || !validQuantity}
            >
              <option value="">Tự động (cùng lô nếu còn hàng rảnh)</option>
              {replacementLots.map((l) => (
                <option key={l.id} value={l.id}>
                  Lô {l.lotNumber ?? '--'} · HSD {formatDate(l.expiryDate)} · rảnh {l.quantityAvailable}
                </option>
              ))}
            </Select>
            {loadingLots && <p className="text-xs text-slate-500 mt-1">Đang tải danh sách lô...</p>}
          </div>

          {outcome && <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2">{outcome}</p>}
          {validQuantity && leavesNothing && (
            <p className="text-xs text-amber-800">
              Phiếu giao sẽ không còn hàng. Nếu đơn cũng không còn hàng nào khác được giữ, hệ thống sẽ từ chối: khi đó chọn lô
              thay thế, hoặc hủy phiếu giao và phần còn lại của đơn trước.
            </p>
          )}

          <div>
            <label htmlFor="write-off-note" className="text-sm font-medium text-slate-700 block mb-1">Ghi chú</label>
            <textarea
              id="write-off-note"
              className="w-full p-3 rounded-lg border border-slate-300 text-sm"
              rows={2}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="VD: Bao bị rách khi vận chuyển"
            />
          </div>
        </div>
      </ModalLayout>
    </DetailModal>
  )
}
