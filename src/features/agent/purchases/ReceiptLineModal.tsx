import Select from '@/components/ui/Select'
import PermissionAction from '@/components/auth/PermissionAction'
import ModalLayout from '@/components/ui/ModalLayout'
import { useEffect, useMemo, useState } from 'react'
import { describeError } from '@/api/client'
import { goodsReceiptsApi, type GoodsReceipt, type GoodsReceiptItem, type PlannedReceiptItem } from '@/api/goodsReceiptsApi'
import { productLookupApi, type ProductDetail, type StoreProductRef } from '@/api/productLookupApi'
import { purchasePlansApi, type PurchasePlan } from '@/api/purchasePlansApi'
import DetailModal from '@/components/ui/DetailModal'
import { useToast } from '@/context/ToastContext'
import { usePermission } from '@/context/PermissionContext'
import { formatVnd } from '@/utils/money'
import { formatQty, todayInput, unitLabel } from '@/utils/units'
import StoreProductSearch from './StoreProductSearch'
import DateInput from '@/components/ui/DateInput'
import ReceiptLotPicker from './ReceiptLotPicker'

interface ReceiptLineModalProps {
  receiptId: string
  purchasePlanId?: string | null
  /** The line being edited; null adds a new one (product and packaging are chosen). */
  item: GoodsReceiptItem | null
  plannedItem?: PlannedReceiptItem
  onClose: () => void
  onSaved: (receipt: GoodsReceipt) => void
}

const inputClassName =
  'w-full h-10 px-3 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors disabled:bg-slate-50'

export default function ReceiptLineModal({ receiptId, purchasePlanId, item, plannedItem, onClose, onSaved }: ReceiptLineModalProps) {
  const { showToast } = useToast()
  const { has } = usePermission()
  const editing = item !== null

  const [picked, setPicked] = useState<Pick<StoreProductRef, 'id' | 'productId' | 'name' | 'sku' | 'storeSku'> | null>(
    () => plannedItem ? { id: plannedItem.storeProductId, productId: plannedItem.productId, name: plannedItem.productName, sku: plannedItem.sku, storeSku: null } : null,
  )
  const [product, setProduct] = useState<ProductDetail | null>(null)
  const [productLoading, setProductLoading] = useState(editing || !!plannedItem)
  const [productError, setProductError] = useState('')
  const [packagingId, setPackagingId] = useState(item?.productPackagingId ?? plannedItem?.productPackagingId ?? '')
  const [quantity, setQuantity] = useState(item ? String(item.receivedQuantity) : plannedItem?.suggestedPurchaseQuantity ? String(plannedItem.suggestedPurchaseQuantity) : '')
  const [rejectedQuantity, setRejectedQuantity] = useState(String(item?.rejectedQuantity ?? 0))
  const [qualityNote, setQualityNote] = useState(item?.qualityNote ?? '')
  const [cost, setCost] = useState(item ? String(item.purchaseUnitCost) : plannedItem?.estimatedUnitCost == null ? '' : String(plannedItem.estimatedUnitCost))
  const [lot, setLot] = useState(item?.supplierLotNumber ?? '')
  const [lotMode, setLotMode] = useState<'manufacturer' | 'existing'>('manufacturer')
  const [selectedLotId, setSelectedLotId] = useState('')
  const [mfg, setMfg] = useState(item?.manufacturingDate ?? '')
  const [expiry, setExpiry] = useState(item?.expiryDate ?? '')
  const [note, setNote] = useState(item?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [plan, setPlan] = useState<PurchasePlan | null>(null)
  const [planError, setPlanError] = useState(false)
  const [choosingPlanProduct, setChoosingPlanProduct] = useState(false)
  const showPlanProducts = !!purchasePlanId && !editing && has('REPLENISHMENT.READ')

  useEffect(() => {
    if (!showPlanProducts || !purchasePlanId) return
    const controller = new AbortController()
    purchasePlansApi.get(purchasePlanId, controller.signal).then(result => {
      if (!controller.signal.aborted) setPlan(result)
    }).catch(() => { if (!controller.signal.aborted) setPlanError(true) })
    return () => controller.abort()
  }, [purchasePlanId, showPlanProducts])

  const planReceipt = plan?.receipts.find(receipt => receipt.id === receiptId)
  const candidates = plan?.lines.map(line => ({
    ...line,
    availableForReceipt: line.remainingBaseQuantity - (planReceipt?.lines ?? [])
      .filter(received => received.storeProductId === line.storeProductId).reduce((sum, received) => sum + received.baseQuantity, 0),
  })) ?? []
  const plannedLine = candidates.find(line => line.storeProductId === picked?.id)

  function pickProduct(product: StoreProductRef, packaging = '') {
    setPicked(product)
    setPackagingId(packaging)
    setProductLoading(true)
    setProductError('')
  }

  async function pickPlannedProduct(id: string) {
    const line = candidates.find(entry => entry.storeProductId === id)
    if (!line) return
    setChoosingPlanProduct(true)
    try {
      pickProduct(await productLookupApi.getStoreProduct(id), line.productPackagingId)
    } catch (error) {
      showToast(describeError(error, 'Không tải được sản phẩm trong kế hoạch'), 'error')
    } finally {
      setChoosingPlanProduct(false)
    }
  }

  // Do not save until the product's lot/expiry requirements have been loaded.
  useEffect(() => {
    if (!item && !picked) return
    let cancelled = false
    const productId = item
      ? productLookupApi.getStoreProduct(item.storeProductId).then(sp => sp.productId)
      : Promise.resolve(picked!.productId)
    productId.then(id => productLookupApi.getProduct(id))
      .then((p) => {
        if (!cancelled) setProduct(p)
      })
      .catch(err => {
        if (!cancelled) setProductError(describeError(err, 'Không tải được thông tin sản phẩm. Đóng và mở lại để thử lại.'))
      })
      .finally(() => { if (!cancelled) setProductLoading(false) })
    return () => {
      cancelled = true
    }
  }, [item, picked])

  const purchasePackagings = useMemo(() => (product?.packagings ?? []).filter((p) => p.isPurchaseUnit && p.status === 'ACTIVE'), [product])
  const chosen = product?.packagings.find((p) => p.id === packagingId) ?? null
  const baseUnit = product?.packagings.find((p) => p.isBaseUnit)?.unitCode ?? null
  const conversion = chosen?.conversionToBase ?? item?.conversionToBaseSnapshot ?? 0

  const suggestedQuantity = plannedLine && conversion > 0
    ? Math.floor(plannedLine.availableForReceipt / conversion)
    : 0

  const qty = Number(quantity)
  const unitCost = Number(cost)
  const qtyOk = Number.isInteger(qty) && qty >= 1
  const rejected = Number(rejectedQuantity)
  const qualityOk = rejectedQuantity.trim() !== '' && Number.isInteger(rejected) && rejected >= 0 && rejected <= qty
  const accepted = qty - rejected
  const costOk = /^\d+(\.\d{1,2})?$/.test(cost.trim())
  const needLot = product?.requiresLotTracking ?? false
  const needExpiry = product?.requiresExpiryDate ?? false

  let problem: string | null = null
  if (!editing && !picked) problem = 'Chọn sản phẩm.'
  else if (productError) problem = productError
  else if (productLoading || !product) problem = 'Đang tải quy định số lô và hạn dùng của sản phẩm...'
  else if (!editing && (!packagingId || !purchasePackagings.some(packaging => packaging.id === packagingId))) problem = 'Chọn quy cách nhập.'
  else if (quantity !== '' && !qtyOk) problem = 'Số lượng phải là số nguyên từ 1 trở lên.'
  else if (!qualityOk) problem = 'Số lượng lỗi phải là số nguyên từ 0 đến số lượng thực nhận.'
  else if (cost.trim() !== '' && !costOk) problem = 'Đơn giá nhập tối đa 2 chữ số thập phân, không âm.'
  else if (needLot && lotMode === 'existing' && !selectedLotId) problem = 'Chọn lô trùng với số lô và hạn dùng trên hàng thực nhận.'
  else if (needLot && lot.trim() === '') problem = 'Nhập LOT / Batch / Số lô in trên bao bì. Nếu không đọc được, cần xác minh với nhà cung cấp.'
  else if (needExpiry && expiry === '') problem = 'Sản phẩm này bắt buộc có hạn dùng.'
  else if (expiry !== '' && expiry < todayInput()) problem = 'Hàng đã hết hạn thì không nhập kho được.'
  else if (mfg !== '' && expiry !== '' && mfg > expiry) problem = 'Ngày sản xuất phải trước hạn dùng.'
  else if (mfg !== '' && mfg > todayInput()) problem = 'Ngày sản xuất không được ở tương lai.'

  const canSubmit = !busy && problem === null && qtyOk && costOk && (editing || (picked !== null && packagingId !== ''))

  const submit = async () => {
    if (!canSubmit) return
    setBusy(true)
    const body = {
      receivedQuantity: qty,
      rejectedQuantity: rejected,
      qualityNote: qualityNote.trim() || null,
      purchaseUnitCost: unitCost,
      supplierLotNumber: lot.trim() || null,
      manufacturingDate: mfg || null,
      expiryDate: expiry || null,
      note: note.trim() || null,
    }
    try {
      const receipt = item
        ? await goodsReceiptsApi.updateItem(receiptId, item.id, body)
        : await goodsReceiptsApi.addItem(receiptId, { ...body, storeProductId: picked!.id, productPackagingId: packagingId })
      showToast(item ? 'Đã sửa dòng hàng' : 'Đã thêm dòng hàng', 'success')
      onSaved(receipt)
    } catch (err) {
      showToast(describeError(err, 'Không lưu được dòng hàng'), 'error')
      setBusy(false)
    }
  }

  return (
    <DetailModal open onClose={busy ? () => undefined : onClose} widthClassName="max-w-2xl">
      <ModalLayout header={<h3 className="text-lg text-slate-900 font-bold">{editing ? 'Sửa dòng hàng' : 'Thêm dòng hàng'}</h3>} footer={<div className="flex flex-wrap items-center justify-end gap-3">
        <button type="button" className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium text-sm shadow-sm disabled:opacity-50" onClick={onClose} disabled={busy}>
          Hủy
        </button>
        <PermissionAction codes={[editing ? 'GOODS_RECEIPTS.UPDATE' : 'GOODS_RECEIPTS.ADD_ITEM']}><button type="button" className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-sm shadow-sm disabled:opacity-50" onClick={submit} disabled={!canSubmit}>
          {busy ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Thêm dòng'}
        </button></PermissionAction>
      </div>} bodyClassName="space-y-4">{editing ? (
        <div className="text-sm">
          <div className="font-medium text-slate-900">{item.productName}</div>
          <div className="font-mono text-xs text-slate-500">
            {item.sku} · {item.packagingName ?? item.unitName}
          </div>
        </div>
      ) : picked ? (
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg">
          <div>
            <div className="text-sm font-medium text-slate-900">{picked.name}</div>
            <div className="font-mono text-xs text-slate-500">{picked.storeSku ?? picked.sku}</div>
          </div>
          <button
            type="button"
            className="text-sm font-medium text-emerald-700 hover:text-emerald-800"
            onClick={() => {
              setPicked(null)
              setProduct(null)
              setPackagingId('')
              setLot('')
              setMfg('')
              setExpiry('')
              setLotMode('manufacturer')
              setSelectedLotId('')
              setProductError('')
            }}
          >
            Đổi sản phẩm
          </button>
        </div>
      ) : (
        <div className="space-y-1">
          {showPlanProducts && !planError ? <>
            <label htmlFor="rl-plan-product" className="text-sm font-medium text-slate-700">Sản phẩm trong kế hoạch</label>
            <Select id="rl-plan-product" className={inputClassName} value="" disabled={!plan || choosingPlanProduct || !candidates.length}
              onChange={event => void pickPlannedProduct(event.target.value)}>
              <option value="">{!plan ? 'Đang tải kế hoạch…' : candidates.length ? 'Chọn sản phẩm theo kế hoạch' : 'Không có sản phẩm trong kế hoạch'}</option>
              {candidates.map(line => <option key={line.storeProductId} value={line.storeProductId}>{line.productName} · {line.sku}</option>)}
            </Select>
          </> : null}
          <label className="text-sm font-medium text-slate-700">{plan ? 'Hoặc tìm sản phẩm ngoài kế hoạch' : 'Sản phẩm *'}</label>
          <StoreProductSearch onPick={pickProduct} />
        </div>
      )}{!editing && picked ? (
        <div className="space-y-1">
          <label className="text-sm font-medium text-slate-700" htmlFor="rl-pack">
            Quy cách nhập *
          </label>
          <Select id="rl-pack" className={inputClassName} value={packagingId} onChange={(e) => setPackagingId(e.target.value)} disabled={productLoading}>
            <option value="">{productLoading ? 'Đang tải...' : purchasePackagings.length === 0 ? 'Sản phẩm chưa có quy cách nhập' : 'Chọn quy cách...'}</option>
            {purchasePackagings.map((p) => (
              <option key={p.id} value={p.id}>
                {p.packagingName ?? p.unitName} (1 = {formatQty(p.conversionToBase)} {unitLabel(baseUnit ?? p.unitCode)})
              </option>
            ))}
          </Select>
          {plan && (!plannedLine || (qtyOk && qty * conversion > plannedLine.availableForReceipt)) &&
            <p className="text-xs text-amber-800">Dòng hàng này cần chủ cửa hàng duyệt.</p>}
          {plannedLine && <p className="text-xs text-on-surface-variant">Số lượng còn trong hạn mức {formatQty(Math.max(0, plannedLine.availableForReceipt))} {unitLabel(plannedLine.baseUnit)}</p>}
        </div>
      ) : null}{product && <fieldset className="space-y-3 rounded-xl border border-slate-200 p-3 sm:p-4" disabled={busy}>
          <legend className="px-1 text-sm font-semibold text-slate-800">Thông tin lô hàng</legend>
          {needLot ? <>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Phương thức nhập số lô">
              {([{ value: 'manufacturer', label: 'Nhập lô mới' }, { value: 'existing', label: 'Chọn lô có sẵn' }] as const).map(mode => <label key={mode.value} className={`relative cursor-pointer rounded-md px-2 py-2 text-center text-sm font-medium transition-colors focus-within:ring-2 focus-within:ring-emerald-500 ${lotMode === mode.value ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                <input type="radio" name="receipt-lot-mode" className="sr-only" value={mode.value} checked={lotMode === mode.value} onChange={() => {
                  setLotMode(mode.value)
                  setSelectedLotId('')
                  setLot('')
                  setMfg('')
                  setExpiry('')
                }} />
                {mode.label}
              </label>)}
            </div>
            {lotMode === 'existing' && <ReceiptLotPicker storeProductId={item?.storeProductId ?? picked!.id} disabled={busy} onPick={existing => {
              setSelectedLotId(existing?.id ?? '')
              setLot(existing?.lotNumber ?? '')
              setMfg(existing?.manufacturingDate ?? '')
              setExpiry(existing?.expiryDate ?? '')
            }} />}
          </> : <p className="text-xs text-slate-500">Tồn kho được quản lý chung. Số lô (nếu có) chỉ lưu trên phiếu nhập.</p>}
          {(!needLot || lotMode === 'manufacturer') && <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700" htmlFor="rl-lot">Số lô nhà sản xuất {needLot ? '*' : '(nếu có)'}</label>
            <input id="rl-lot" className={inputClassName} maxLength={100} value={lot} aria-describedby="rl-lot-help" placeholder="Ví dụ: AT2509-01" onChange={e => setLot(e.target.value)} />
            <p id="rl-lot-help" className="text-xs text-slate-500">Chép đúng LOT / Batch trên bao bì, giữ cả số 0 ở đầu.</p>
          </div>}
          {needLot && <details className="text-xs text-slate-500">
            <summary className="w-fit cursor-pointer rounded hover:text-slate-700 focus-visible:outline-emerald-500">Hướng dẫn phân biệt lô</summary>
            <p className="mt-2 leading-relaxed">Cùng sản phẩm, số lô và hạn dùng thì cộng vào lô cũ. Khác số lô hoặc hạn dùng thì thêm một dòng riêng. Không dùng mã sản phẩm, mã vạch hay số hóa đơn làm số lô.</p>
          </details>}
        </fieldset>}<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700" htmlFor="rl-qty">
              Số lượng nhận *
            </label>
            <input id="rl-qty" type="number" min={1} className={inputClassName} value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder={suggestedQuantity > 0 ? String(suggestedQuantity) : 'Theo quy cách đã chọn'}
              aria-describedby={suggestedQuantity > 0 ? 'rl-qty-suggestion' : undefined} />
            {suggestedQuantity > 0 && <p id="rl-qty-suggestion" className="text-xs text-on-surface-variant">
              Gợi ý theo phần còn lại {formatQty(suggestedQuantity)} quy cách đã chọn.
            </p>}
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700" htmlFor="rl-cost">
              Đơn giá nhập mỗi quy cách (đ) *
            </label>
            <input id="rl-cost" type="number" min={0} step="0.01" className={inputClassName} value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Ví dụ 520000" />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700" htmlFor="rl-expiry">
              Hạn dùng {needExpiry ? '*' : ''}
            </label>
            <DateInput id="rl-expiry" className={inputClassName} value={expiry} min={todayInput()} disabled={needLot && lotMode === 'existing'} onChange={(e) => setExpiry(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700" htmlFor="rl-mfg">
              Ngày sản xuất
            </label>
            <DateInput id="rl-mfg" className={inputClassName} value={mfg} max={todayInput()} disabled={needLot && lotMode === 'existing'} onChange={(e) => setMfg(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700" htmlFor="rl-note">
              Ghi chú
            </label>
            <input id="rl-note" className={inputClassName} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <fieldset className="space-y-3 rounded-xl border border-outline-variant p-4" disabled={busy}>
          <legend className="px-1 text-sm font-semibold">Kiểm nhận chất lượng lô</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1"><label htmlFor="rl-rejected" className="text-sm font-medium">Số lượng lỗi / hỏng</label><input id="rl-rejected" type="number" min={0} max={qtyOk ? qty : undefined} step={1} className={inputClassName} value={rejectedQuantity} onChange={event => setRejectedQuantity(event.target.value)} /></div>
            <div className="space-y-1"><label htmlFor="rl-quality-note" className="text-sm font-medium">Ghi chú chất lượng</label><input id="rl-quality-note" className={inputClassName} maxLength={500} value={qualityNote} onChange={event => setQualityNote(event.target.value)} placeholder="Ví dụ: rách bao, ẩm mốc; giữ riêng chờ xử lý" /></div>
          </div>
          {qtyOk && qualityOk && <p className="text-sm"><span className="font-semibold text-emerald-600">{formatQty(accepted)} quy cách đạt</span> sẽ nhập kho. <span className="font-semibold text-rose-600">{formatQty(rejected)} quy cách lỗi</span> ghi nhận riêng, chờ xử lý.</p>}
        </fieldset>{qtyOk && qualityOk && costOk && conversion > 0 ? (
          <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            Nhập <strong>{formatQty(accepted * conversion)}</strong> {unitLabel(baseUnit ?? '')} hàng đạt vào kho
            {' · '}thành tiền <strong>{formatVnd(accepted * unitCost)}</strong>
            {' · '}giá vốn <strong>{formatVnd(unitCost / conversion)}</strong>/{unitLabel(baseUnit ?? '') || 'đơn vị cơ sở'}
          </p>
        ) : null}{problem ? (
          <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2" role="alert">
            {problem}
          </p>
        ) : null}
      </ModalLayout>
    </DetailModal>
  )
}
