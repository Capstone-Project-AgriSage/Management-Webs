import { useState, type ChangeEvent, type InputHTMLAttributes } from 'react'

type MoneyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max' | 'step'> & {
  /** Whole dong as plain digits ('' when empty): the separators are only on screen. */
  value: string
  onChange: (digits: string) => void
}

const group = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
// A comma starts the decimal part in Vietnamese; there are no fractions of a dong here.
const digitsOf = (text: string) => text.split(',')[0].replace(/\D/g, '').replace(/^0+(?=\d)/, '')

/** Money field that shows thousands separators while typing (1000000 → 1.000.000). */
export default function MoneyInput({ value, onChange, ...props }: MoneyInputProps) {
  // A Vietnamese input method holds the typed digits until it commits them. Rewriting the text meanwhile makes it type them
  // again (1000000 turns into a huge number), so the raw text is left alone and the grouped amount is shown under the field.
  const [composing, setComposing] = useState<string | null>(null)

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target
    if ((e.nativeEvent as InputEvent).isComposing) {
      setComposing(input.value)
      onChange(digitsOf(input.value))
      return
    }
    setComposing(null)
    const caret = input.selectionStart ?? input.value.length
    let digits = digitsOf(input.value)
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

  const grouped = group(value.split('.')[0])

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
          onChange(digitsOf(e.currentTarget.value))
        }}
      />
      {composing !== null && grouped && <span className="block text-xs font-medium tabular-nums text-slate-600">= {grouped} đ</span>}
    </>
  )
}
