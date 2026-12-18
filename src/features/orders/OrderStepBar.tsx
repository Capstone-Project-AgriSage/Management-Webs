import { Check, Ban } from 'lucide-react'
import type { OrderStepState } from './orderStepRules'

/** The steps of the order on top of its detail: done (tick), the one to do now (filled), the ones still to come. */
export default function OrderStepBar({ state }: { state: OrderStepState }) {
  return (
    <div className="space-y-2" data-testid="order-steps">
      <ol className="flex flex-nowrap overflow-x-auto items-center gap-x-1 pb-1" aria-label="Các bước xử lý đơn">
        {state.steps.map((step, index) => {
          const done = !state.cancelled && index < state.current
          const now = !state.cancelled && index === state.current
          return (
            <li key={step.key} className="flex items-center gap-1" aria-current={now ? 'step' : undefined}
              data-state={done ? 'done' : now ? 'current' : 'todo'}>
              {index > 0 && <span aria-hidden="true" className={`h-0.5 w-4 sm:w-6 rounded ${done || now ? 'bg-primary' : 'bg-outline-variant'}`} />}
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                done ? 'bg-primary/10 text-primary'
                  : now ? 'bg-primary text-on-primary shadow-sm'
                    : state.cancelled ? 'bg-surface-container text-on-surface-variant/60 line-through'
                      : 'bg-surface-container text-on-surface-variant'}`}>
                {done ? <Check size={13} aria-hidden="true" /> : <span aria-hidden="true" className="tabular-nums">{index + 1}</span>}
                {step.label}
              </span>
            </li>
          )
        })}
      </ol>
      {state.hint && (
        <p data-testid="order-next-step" className={`flex items-center gap-1.5 text-xs font-medium ${state.cancelled ? 'text-rose-700' : 'text-on-surface-variant'}`}>
          {state.cancelled && <Ban size={13} aria-hidden="true" />}
          {state.hint}
        </p>
      )}
    </div>
  )
}
