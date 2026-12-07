import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ApiError, describeError } from '@/api/client'
import { storeApi, type StoreInfo, type StoreInput } from '@/api/storeApi'
import { usePermission } from '@/context/PermissionContext'
import { useToast } from '@/context/ToastContext'
import { formatDateTime } from '@/utils/units'
import { emptyStoreInput, validateStore, type StoreErrors, type StoreField } from './storeValidation'

const fields: { name: StoreField; label: string; required?: boolean; maxLength: number; type?: string; wide?: boolean; hint?: string }[] = [
  { name: 'name', label: 'Tên cửa hàng', required: true, maxLength: 200, wide: true },
  { name: 'addressLine', label: 'Địa chỉ (số nhà, đường)', required: true, maxLength: 500, wide: true },
  { name: 'ward', label: 'Phường/xã', maxLength: 150 },
  { name: 'district', label: 'Quận/huyện', maxLength: 150 },
  { name: 'province', label: 'Tỉnh/thành', required: true, maxLength: 150, wide: true },
  { name: 'phoneNumber', label: 'Số điện thoại', maxLength: 20, type: 'tel' },
  { name: 'email', label: 'Email', maxLength: 255, type: 'email' },
  { name: 'taxCode', label: 'Mã số thuế', maxLength: 14, hint: '10 đến 14 ký tự: số và dấu gạch ngang' },
]

const toInput = (store: StoreInfo): StoreInput => ({
  name: store.name, addressLine: store.addressLine, province: store.province, ward: store.ward ?? '', district: store.district ?? '',
  phoneNumber: store.phoneNumber ?? '', email: store.email ?? '', taxCode: store.taxCode ?? '',
})

const valueOf = (store: StoreInfo, name: StoreField) => store[name] ?? ''

// The API reports field errors as { Name: [...] } or { name: [...] }; keep only the fields this form has.
function serverFieldErrors(err: unknown): StoreErrors {
  if (!(err instanceof ApiError) || !err.errors) return {}
  const result: StoreErrors = {}
  for (const [key, messages] of Object.entries(err.errors)) {
    const field = (key.charAt(0).toLowerCase() + key.slice(1)) as StoreField
    if (fields.some(f => f.name === field) && messages.length > 0) result[field] = messages.join('; ')
  }
  return result
}

/** "Thông tin cửa hàng": everyone with STORE.READ sees it; STORE.UPDATE (Admin, Store Owner) also edits it. */
export default function StoreInformationPanel() {
  const { has } = usePermission()
  const { showToast } = useToast()
  const canUpdate = has('STORE.UPDATE')
  const [store, setStore] = useState<StoreInfo | null>(null)
  const [loadError, setLoadError] = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<StoreInput>(emptyStoreInput)
  const [errors, setErrors] = useState<StoreErrors>({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoadError('')
    try { setStore(await storeApi.get(signal)) }
    catch (err) { if (!signal?.aborted) setLoadError(describeError(err, 'Không tải được thông tin cửa hàng')) }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  const startEditing = () => { if (!store) return; setDraft(toInput(store)); setErrors({}); setFormError(''); setEditing(true) }
  const cancelEditing = () => { if (saving) return; setEditing(false); setErrors({}); setFormError('') }
  const change = (name: StoreField, value: string) => {
    setDraft(current => ({ ...current, [name]: value }))
    setErrors(current => current[name] ? { ...current, [name]: undefined } : current)
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const found = validateStore(draft)
    setErrors(found); setFormError('')
    if (Object.keys(found).length > 0) return
    setSaving(true)
    try {
      const saved = await storeApi.update({ ...draft, name: draft.name.trim(), addressLine: draft.addressLine.trim(), province: draft.province.trim() })
      setStore(saved); setEditing(false)
      showToast('Đã lưu thông tin cửa hàng.')
    } catch (err) {
      const fromServer = serverFieldErrors(err)
      setErrors(fromServer)
      setFormError(Object.keys(fromServer).length > 0 ? 'Vui lòng kiểm tra các trường được đánh dấu.' : describeError(err, 'Không lưu được thông tin cửa hàng'))
    } finally { setSaving(false) }
  }

  return <section aria-labelledby="store-information-title" className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 id="store-information-title" className="text-base font-semibold text-slate-900">Thông tin cửa hàng</h2>
        <p className="mt-1 text-sm text-slate-600">Tên, địa chỉ, số điện thoại, email và mã số thuế in trên hóa đơn mới. Hóa đơn đã phát hành giữ nguyên thông tin lúc phát hành.</p>
      </div>
      {store && !editing && canUpdate && <button type="button" onClick={startEditing} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white">Chỉnh sửa</button>}
    </div>

    {loadError ? <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-rose-700">
      <span>{loadError}</span>
      <button type="button" onClick={() => void load()} className="rounded-lg border border-rose-200 px-3 py-1.5">Thử lại</button>
    </div> : !store ? <p role="status" className="text-sm text-slate-500">Đang tải thông tin cửa hàng...</p> : editing ? <form onSubmit={save} noValidate className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        {fields.map(field => {
          const error = errors[field.name]
          const id = `store-${field.name}`
          return <label key={field.name} htmlFor={id} className={`block text-sm text-slate-700 ${field.wide ? 'md:col-span-2' : ''}`}>
            {field.label}{field.required && <span aria-hidden="true" className="text-rose-600"> *</span>}
            <input id={id} name={field.name} type={field.type ?? 'text'} value={draft[field.name]} maxLength={field.maxLength} disabled={saving}
              aria-required={field.required || undefined} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : field.hint ? `${id}-hint` : undefined}
              onChange={event => change(field.name, event.target.value)}
              className={`mt-1 w-full rounded-lg border px-3 py-2 ${error ? 'border-rose-400' : 'border-slate-200'}`} />
            {error ? <span id={`${id}-error`} role="alert" className="mt-1 block text-xs text-rose-700">{error}</span>
              : field.hint ? <span id={`${id}-hint`} className="mt-1 block text-xs text-slate-500">{field.hint}</span> : null}
          </label>
        })}
      </div>
      {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={saving} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white disabled:opacity-50">{saving ? 'Đang lưu...' : 'Lưu thông tin'}</button>
        <button type="button" disabled={saving} onClick={cancelEditing} className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-600 disabled:opacity-50">Hủy</button>
      </div>
    </form> : <dl className="grid gap-x-6 gap-y-3 text-sm md:grid-cols-2">
      {fields.map(field => {
        const value = valueOf(store, field.name)
        return <div key={field.name} className={field.wide ? 'md:col-span-2' : ''}>
          <dt className="text-slate-500">{field.label}</dt>
          <dd className="mt-0.5 font-medium text-slate-900">{value || <span className="font-normal text-slate-400">Chưa cập nhật</span>}</dd>
        </div>
      })}
      <div><dt className="text-slate-500">Mã cửa hàng</dt><dd className="mt-0.5 font-medium text-slate-900">{store.code}</dd></div>
      <div><dt className="text-slate-500">Cập nhật lần cuối</dt><dd className="mt-0.5 font-medium text-slate-900">{formatDateTime(store.updatedAt)}</dd></div>
    </dl>}
    {store && !canUpdate && !editing && <p className="text-xs text-slate-500">Chỉ chủ cửa hàng và quản trị viên được sửa thông tin này.</p>}
  </section>
}
