import type { KeyboardEvent, ReactNode } from 'react'
import { Link, type To } from 'react-router-dom'

type TabItem = { id: string; label: ReactNode }
type ButtonItem = TabItem & { disabled?: boolean; triggerId?: string; panelId?: string }
type SharedProps = { label: string; active?: string }
type TabsProps<T extends string> = SharedProps & (
  | { items: readonly (TabItem & { to: To })[]; onChange?: never; pressed?: never }
  | { items: readonly (ButtonItem & { id: T })[]; onChange: (id: T) => void; pressed?: boolean }
)

function handleTabKeys(event: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'))
  const current = tabs.findIndex(tab => tab === event.target)
  if (current < 0) return
  event.preventDefault()
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
    : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
  if (next === current) return
  tabs[next].focus()
  tabs[next].click()
}

export default function SectionTabs<T extends string>(props: TabsProps<T>) {
  const { active, label } = props
  const listClass = 'inline-flex w-fit min-w-0 max-w-full flex-wrap gap-0.5 rounded-[10px] border border-outline-variant bg-[var(--color-surface-container-lowest)] p-1'
  const itemClass = (selected: boolean) => {
    const base = 'inline-flex min-h-8 min-w-0 max-w-full items-center gap-1.5 rounded-md px-3 py-1.5 text-left text-sm font-semibold leading-5 transition-colors focus-visible:-outline-offset-2 [overflow-wrap:anywhere]'
    return `${base} ${selected ? 'bg-linear-to-br from-primary to-primary-dark text-on-primary shadow-sm' : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'}`
  }

  if (!props.onChange) {
    return (
      <nav aria-label={label} className={listClass}>
        {props.items.map(item => (
          <Link key={item.id} to={item.to} aria-current={item.id === active ? 'page' : undefined} className={itemClass(item.id === active)}>
            {item.label}
          </Link>
        ))}
      </nav>
    )
  }

  const { items, onChange, pressed } = props
  const focusable = items.find(item => item.id === active && !item.disabled) ?? items.find(item => !item.disabled)
  return (
    <div role={pressed ? 'group' : 'tablist'} aria-label={label} className={listClass} onKeyDown={pressed ? undefined : handleTabKeys}>
      {items.map(item => {
        const selected = item.id === active
        return (
          <button
            key={item.id}
            id={item.triggerId}
            type="button"
            role={pressed ? undefined : 'tab'}
            aria-selected={pressed ? undefined : selected}
            aria-pressed={pressed ? selected : undefined}
            aria-controls={item.panelId}
            tabIndex={pressed ? undefined : item === focusable ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={`${itemClass(selected)} disabled:cursor-not-allowed disabled:opacity-50`}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

