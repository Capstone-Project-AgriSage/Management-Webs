import MoneyInput from '@/components/ui/MoneyInput'
import Select from '@/components/ui/Select'
import ModalLayout from '@/components/ui/ModalLayout'
import { useEffect, useState, type ReactNode } from 'react'
import Modal from '@/components/ui/Modal'

export interface PromptField {
  key: string
  label: string
  type?: 'text' | 'textarea' | 'number' | 'money' | 'date' | 'select'
  required?: boolean
  placeholder?: string
  min?: string
  max?: string
  step?: string
  options?: { value: string; label: string }[]
  hint?: string
  /** Why the current value cannot be submitted, or null: shown under the field, and the submit button waits for a fix. */
  check?: (value: string) => string | null
  /** A line under the field computed from its current value, e.g. an amount written out ("= 50.000.000 đ"). */
  preview?: (value: string) => ReactNode
}

interface PromptModalProps {
  open: boolean
  title: string
  description?: ReactNode
  fields: PromptField[]
  initialValues?: Record<string, string>
  submitLabel: string
  danger?: boolean
  loading?: boolean
  onClose: () => void
  onSubmit: (values: Record<string, string>) => void
}

const inputClassName =
  'w-full px-3 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500'

/** Small form dialog for actions that need a reason, an amount or a date (credit/debt actions all require a reason). */
export default function PromptModal({ open, title, description, fields, initialValues, submitLabel, danger, loading, onClose, onSubmit }: PromptModalProps) {
  const [values, setValues] = useState<Record<string, string>>({})

  useEffect(() => {
    if (open) setValues(Object.fromEntries(fields.map((f) => [f.key, initialValues?.[f.key] ?? ''])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const missing = fields.some((f) => f.required && !String(values[f.key] ?? '').trim())
  const problems = Object.fromEntries(fields.map((f) => [f.key, f.check?.(values[f.key] ?? '') ?? null]))
  const blocked = missing || Object.values(problems).some(Boolean)

  return (
    <Modal open={open} onClose={onClose} title={title} description={description} busy={loading}>
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault()
          if (!blocked && !loading) onSubmit(values)
        }}
      >
        <ModalLayout footer={<div className="flex flex-wrap items-center justify-end gap-3">
          <button type="button" className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium" onClick={onClose}>
            Hủy
          </button>
          <button
            type="submit"
            disabled={blocked || loading}
            className={`px-4 py-2 rounded-lg text-white text-sm font-medium disabled:opacity-50 ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-600 hover:bg-emerald-700'}`}
          >
            {loading ? 'Đang xử lý...' : submitLabel}
          </button>
        </div>} bodyClassName="grid grid-cols-1 sm:grid-cols-2 gap-5">{fields.map((f) => {
          const id = `prompt-${f.key}`
          const problem = problems[f.key]
          const preview = problem ? null : f.preview?.(values[f.key] ?? '')
          const common = {
            id,
            value: values[f.key] ?? '',
            placeholder: f.placeholder,
            onChange: (e: { target: { value: string } }) => setValues((prev) => ({ ...prev, [f.key]: e.target.value })),
            'aria-invalid': problem ? true : undefined,
            'aria-describedby': problem || preview ? `${id}-note` : undefined,
          }
          return (
            <div key={f.key} className={`space-y-1 ${f.type === 'textarea' ? 'sm:col-span-2' : ''}`}>
              <label htmlFor={id} className="text-sm font-medium text-slate-700">
                {f.label}
                {f.required && <span className="text-rose-600 ml-0.5">*</span>}
              </label>
              {f.type === 'textarea' ? (
                <textarea {...common} rows={3} className={`${inputClassName} py-2`} />
              ) : f.type === 'select' ? (
                <Select {...common} className={`${inputClassName} h-10`}>
                  <option value="">-- Chọn --</option>
                  {(f.options ?? []).map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </Select>
              ) : f.type === 'money' ? (
                <MoneyInput {...common} onChange={(v) => setValues((prev) => ({ ...prev, [f.key]: v }))} className={`${inputClassName} h-10 tabular-nums ${problem ? 'border-rose-400' : ''}`} />
              ) : (
                <input {...common} type={f.type ?? 'text'} min={f.min} max={f.max} step={f.step} className={`${inputClassName} h-10 ${problem ? 'border-rose-400' : ''}`} />
              )}
              {(problem || preview) && <p id={`${id}-note`} aria-live="polite" className={`text-xs tabular-nums ${problem ? 'text-rose-600' : 'font-medium text-slate-600'}`}>{problem ?? preview}</p>}
              {f.hint && !problem && <p className="text-xs text-slate-500">{f.hint}</p>}
            </div>
          )
        })}
        </ModalLayout>
      </form>
    </Modal>
  )
}
