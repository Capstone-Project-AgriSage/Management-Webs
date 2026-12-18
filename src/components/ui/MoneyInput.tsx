import { useState, type ChangeEvent, type InputHTMLAttributes } from 'react'
import { moneyEditDigits } from '@/utils/money'

type MoneyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max' | 'step'> & {
  /** Whole dong as plain digits ('' when empty): the separators are only on screen. */
  value: string
  onChange: (digits: string) => void
}

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const digitsOf = (text: string) => text.replace(/\D/g, '').replace(/^0+(?=\d)/, '')

/** Money field that shows thousands separators while typing (1000000 → 1.000.000). */
export default function MoneyInput({ value, onChange, ...props }: MoneyInputProps) {
  // A Vietnamese input method holds the typed digits until it commits them. Rewriting the text meanwhile makes it type them
  // again (1000000 turns into a huge number), so the raw text is left alone and the grouped amount is shown under the field.
  const [composing, setComposing] = useState<string | null>(null)

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target
    if ((e.nativeEvent as InputEvent).isComposing) {
      setComposing(input.value)
      return
    }
    setComposing(null)
    const caret = input.selectionStart ?? input.value.length
    const edit = e.nativeEvent as InputEvent
    let digits = moneyEditDigits(input.value, edit.inputType, edit.data)
    if (digits === null) {
      input.value = group(value)
      return
    }
    let before = digitsOf(input.value.slice(0, caret)).length

    // Backspace or Delete on a separator removes the digit next to it, otherwise the key would seem to do nothing.
    const kind = (e.nativeEvent as InputEvent).inputType
    if (digits === value && (kind === 'deleteContentBackward' || kind === 'deleteContentForward')) {
      if (kind === 'deleteContentBackward') before -= 1
      digits = digitsOf(digits.slice(0, before) + digits.slice(before + 1))
    }

    // Write the grouped text and put the caret back after the same number of digits.
    const text = group(digits)
    input.value = text
    let position = 0
    for (let seen = 0; position < text.length && seen < before; position++) if (text[position] !== '.') seen++
    input.setSelectionRange(position, position)
    onChange(digits)
  }

  const grouped = /^\d*$/.test(value) ? group(value) : value

  return (
    <>
      <input
        {...props}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={composing ?? grouped}
        onChange={handleChange}
        onCompositionEnd={(e) => {
          setComposing(null)
          const digits = moneyEditDigits(e.currentTarget.value, 'insertCompositionText', e.data)
          if (digits !== null) onChange(digits)
        }}
      />
      {composing !== null && grouped && <span className="block text-xs font-medium tabular-nums text-slate-600">= {grouped} đ</span>}
    </>
  )
}
