import Select from '@/components/ui/Select'
import { useEffect, useState } from 'react'
import { suppliersApi, type Supplier } from '@/api/suppliersApi'

interface SupplierSelectProps {
  value: string
  onChange: (supplierId: string) => void
  /** Only suppliers still cooperating (the receipt rules need an active supplier). */
  activeOnly?: boolean
  /** First option when nothing is chosen. */
  emptyLabel?: string
  id?: string
  className?: string
  disabled?: boolean
}

const selectClassName =
  'w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors'

export default function SupplierSelect({ value, onChange, activeOnly = true, emptyLabel = 'Chọn nhà cung cấp...', id, className = '', disabled = false }: SupplierSelectProps) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      const rows: Supplier[] = []
      let page = 1
      while (!controller.signal.aborted) {
        const result = await suppliersApi.list({ isActive: activeOnly ? true : undefined, page, pageSize: 100 }, controller.signal)
        rows.push(...result.items)
        if (page >= result.totalPages) break
        page++
      }
      if (!controller.signal.aborted) setSuppliers(rows)
    }
    void load()
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => {
      controller.abort()
    }
  }, [activeOnly])

  return (
    <Select id={id} className={`${selectClassName} ${className}`} value={value} onChange={(e) => onChange(e.target.value)} disabled={loading || disabled}>
      <option value="">{loading ? 'Đang tải...' : emptyLabel}</option>
      {suppliers.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
          {s.code ? ` (${s.code})` : ''}
          {!s.isActive ? ' - ngừng hợp tác' : ''}
        </option>
      ))}
    </Select>
  )
}
