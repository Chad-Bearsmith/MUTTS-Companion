import { useId } from 'react'
import type { ReactNode } from 'react'

export function PlayNumber({ label, value, onChange, onStep, headingAction, disabled, max = Number.MAX_SAFE_INTEGER }: {
  headingAction?: ReactNode
  disabled?: boolean
  max?: number
  label: string
  value: number | null
  onChange: (value: number | null) => void
  onStep?: (delta: number) => void
}) {
  const id = useId()
  return (
    <div className="play-number">
      <div className="number-heading"><label htmlFor={id}>{label}</label>{headingAction}</div>
      <div className={onStep ? 'play-stepper' : undefined}>
        {onStep && <button type="button" className="secondary-button" disabled={disabled || value === 0} aria-label={`Decrease ${label}`} onClick={() => onStep(-1)}>−</button>}
        <input
          key={value}
          id={id}
          type="number"
          inputMode="numeric"
          min={0}
          max={max} disabled={disabled}
          step={1}
          defaultValue={value ?? ''}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
          onBlur={(event) => {
            const input = event.currentTarget
            if (!input.validity.valid || (onStep && input.value === '')) {
              input.value = String(value ?? '')
              return
            }
            const next = input.value === '' ? null : input.valueAsNumber
            if (next !== value) onChange(next)
          }}
        />
        {onStep && <button type="button" className="secondary-button" disabled={disabled || (value !== null && value >= max)} aria-label={`Increase ${label}`} onClick={() => onStep(1)}>+</button>}
      </div>
    </div>
  )
}

export function stepValue(value: number, delta: number) {
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value + delta))
}
