import { useId, useState } from 'react'
import type { ReactNode } from 'react'

export function PlayNumber({ label, value, onChange, onStep, headingAction, disabled, live = false, min = 0, max = Number.MAX_SAFE_INTEGER }: {
  headingAction?: ReactNode
  disabled?: boolean
  live?: boolean
  min?: number
  max?: number
  label: string
  value: number | null
  onChange: (value: number) => void
  onStep?: (delta: number) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="play-number">
      <div className="number-heading"><label htmlFor={id}>{label}</label>{headingAction}</div>
      <div className={onStep ? 'play-stepper' : undefined}>
        {onStep && <button type="button" className="secondary-button" disabled={disabled || (value ?? 0) <= min}
          aria-label={`Decrease ${label}`} onClick={() => onStep(-1)}>−</button>}
        <input
          id={id}
          type="number"
          inputMode={min < 0 ? 'text' : 'numeric'}
          min={min}
          max={max}
          disabled={disabled}
          step={1}
          value={draft ?? value ?? ''}
          onChange={(event) => {
            const input = event.currentTarget
            setDraft(input.value)
            const next = input.value === '' ? 0 : input.valueAsNumber
            if (live && input.validity.valid && next !== value) onChange(next)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          onBlur={(event) => {
            const input = event.currentTarget
            setDraft(null)
            if (!input.validity.valid || (draft === null && value === null)) return
            const next = input.value === '' ? 0 : input.valueAsNumber
            if (next !== value) onChange(next)
          }}
        />
        {onStep && <button type="button" className="secondary-button" disabled={disabled || (value ?? 0) >= max}
          aria-label={`Increase ${label}`} onClick={() => onStep(1)}>+</button>}
      </div>
    </div>
  )
}

export function stepValue(value: number, delta: number) {
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value + delta))
}
