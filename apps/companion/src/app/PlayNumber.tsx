import { SheetIcon } from './SheetIcon'
import { createContext, useContext, useId, useState } from 'react'

export const NumberDraftReset = createContext(0)

type NumberProps = {
  wholeInput?: boolean
  disabled?: boolean
  onClear?: () => void
  min?: number
  max?: number
  label: string
  icon?: string
  trigger?: import('react').ReactNode
  shortLabel?: string
  value: number | null
  onChange: (value: number) => void
  onStep?: (delta: number) => void
}

export function PlayNumber(props: NumberProps) {
  return <NumberInput key={useContext(NumberDraftReset)} {...props} />
}

function NumberInput({ wholeInput, trigger,label, icon, shortLabel, value, onChange, onClear, onStep, disabled, min = 0, max = Number.MAX_SAFE_INTEGER }: NumberProps) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  function step(delta: number) {
    setDraft(null)
    setInvalid(false)
    onStep?.(delta)
  }
  return (
    <div className="play-number" data-update-pending={invalid || undefined}>
      {trigger}<label className="number-heading" htmlFor={id}>{icon && <SheetIcon name={icon}/>}{shortLabel ? <><span className="wide-label">{label}</span><span className="narrow-label">{shortLabel}</span></> : label}</label>
      <div className={onStep ? 'play-stepper' : undefined} data-long-value={String(draft ?? value ?? '').length > 3 || undefined}>
        {onStep && <button type="button" className="secondary-button" disabled={disabled || (value ?? 0) <= min}
          aria-label={`Decrease ${label}`} onClick={() => step(-1)}>−</button>}
        <input
          id={id}
          aria-label={shortLabel ? label : undefined}
          type="number"
          inputMode={min < 0 ? 'text' : 'numeric'}
          min={min}
          max={max}
          disabled={disabled}
          step={1}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? id + '-error' : undefined}
          value={draft ?? value ?? ''}
          onChange={(event) => {
            const input = event.currentTarget
            if(wholeInput && !input.validity.valid){
              // A leading minus is incomplete until the next digit.
              if (input.validity.badInput && min < 0) {
                setDraft('')
                onChange(0)
                return
              }
              input.value=draft??String(value??'')
              return
            }
            setDraft(input.value)
            setInvalid(!input.validity.valid)
            if (!input.validity.valid) return
            if (input.value !== '') onChange(input.valueAsNumber)
            else if (onClear) onClear()
            else onChange(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              if (event.currentTarget.validity.valid) setDraft(null)
            }
          }}
          onBlur={(event) => {
            const input = event.currentTarget
            if (!input.validity.valid) return
            setDraft(null)
          }}
        />
        {onStep && <button type="button" className="secondary-button" disabled={disabled || (value ?? 0) >= max}
          aria-label={`Increase ${label}`} onClick={() => step(1)}>+</button>}
      </div>
      {invalid && <small id={id + '-error'} role="alert">Enter a whole number {max < Number.MAX_SAFE_INTEGER
        ? 'from ' + min + ' to ' + max : min >= 0 ? 'of ' + min + ' or more' : 'within the supported range'}.</small>}
    </div>
  )
}

export function stepValue(value: number, delta: number) {
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value + delta))
}
