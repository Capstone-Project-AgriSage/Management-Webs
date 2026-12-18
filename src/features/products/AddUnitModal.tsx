import { useRef, useState } from 'react'
import FormModal from '@/components/ui/FormModal'
import { useToast } from '@/context/ToastContext'
import { describeError } from '@/api/client'
import { productsApi, type UnitOption } from '@/api/productsApi'

interface AddUnitModalProps {
  open: boolean
  onClose: () => void
  /** The unit as the server saved it (with its generated code), already active. */
  onCreated: (unit: UnitOption) => void
}

const EMPTY = { name: '', symbol: '' }

/** Adds a unit the seeded list does not have (can, lon, tấn...). Only a name is needed; the code is made by the server. */
export default function AddUnitModal({ open, onClose, onCreated }: AddUnitModalProps) {
  const { showToast } = useToast()
  const [values, setValues] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)

  const close = () => {
    setValues(EMPTY)
    onClose()
  }

  const save = async () => {
    if (saving.current) return
    const name = values.name.trim()
    const symbol = values.symbol.trim()
    if (!name) { showToast('Nhập tên đơn vị.', 'warning'); return }
    if (name.length > 100) { showToast('Tên đơn vị tối đa 100 ký tự.', 'warning'); return }
    if (symbol.length > 20) { showToast('Ký hiệu tối đa 20 ký tự.', 'warning'); return }
    saving.current = true
    setBusy(true)
    try {
      const unit = await productsApi.createUnit({ name, symbol: symbol || null })
      showToast(`Đã thêm đơn vị ${unit.name}`, 'success')
      setValues(EMPTY)
      onCreated(unit)
    } catch (err) {
      showToast(describeError(err, 'Không thêm được đơn vị'), 'error')
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <FormModal
      open={open}
      busy={busy}
      onClose={() => { if (!busy) close() }}
      title="Thêm đơn vị"
      values={values}
      onChange={(key, value) => setValues((prev) => ({ ...prev, [key]: value }))}
      onSubmit={() => void save()}
      submitLabel={busy ? 'Đang lưu...' : 'Lưu'}
      fields={[
        { key: 'name', label: 'Tên đơn vị', required: true, placeholder: 'VD: Can' },
        { key: 'symbol', label: 'Ký hiệu', placeholder: 'VD: can' },
        { key: 'hint', type: 'note', content: <p className="text-xs text-slate-500">Mã đơn vị được tạo tự động từ tên.</p> },
      ]}
    />
  )
}
