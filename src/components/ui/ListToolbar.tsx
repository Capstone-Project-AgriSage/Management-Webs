import type { ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import SearchInput from './SearchInput'

interface ListToolbarProps {
  search?: { value: string; onChange: (value: string) => void; placeholder: string; label?: string }
  children?: ReactNode
  actions?: ReactNode
  footer?: ReactNode
  onClear: () => void
  disabled?: boolean
  showClear?: boolean
  clearStyle?: 'button' | 'text'
  layout?: 'split' | 'grid' | 'compact'
}

/** Search and actions on the left; filters in a two-column grid on the right. */
export default function ListToolbar({ search, children, actions, footer, onClear, disabled = false, layout = 'split', showClear = true, clearStyle = 'button' }: ListToolbarProps) {
  return <div className={`agrisage-list-toolbar ${search ? 'agrisage-list-toolbar-with-search' : 'agrisage-list-toolbar-filters-only'}`} data-layout={layout} role="group" aria-label="Tìm kiếm và bộ lọc">
    {search && <SearchInput {...search} className="relative flex-1 min-w-0" />}
    <div className="agrisage-list-filters">{children}</div>
    <div className="agrisage-list-actions">
      {showClear && <button type="button" className={clearStyle === 'text' ? 'agrisage-clear-filters-text' : 'agrisage-clear-filters'} onClick={onClear} disabled={disabled}>
        <RefreshCw size={14} aria-hidden="true" /> Xóa lọc
      </button>}
      {actions}
    </div>
    {footer && <div className="agrisage-toolbar-footer col-span-full min-w-0">{footer}</div>}
  </div>
}
