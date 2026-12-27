import { useId, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { alphabetical } from './alphabetical'

export type Suggestion = { value: string; label: string; detail?: string; price?: string }

export function textSuggestions(values: readonly string[]): Suggestion[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))].map((value) => ({ value, label: value }))
}

export function SuggestInput({ label, value, choices, onChange, onPick, onBlur, selectOnly = false, grouped = false, preFiltered = false, noResults,
  browse = false, filterValue, placeholder, required, describedBy, invalid }: {
  label: string
  value: string
  choices: readonly Suggestion[]
  onChange: (value: string) => void
  onPick?: (value: string) => void
  onBlur?: () => void
  grouped?: boolean
  selectOnly?: boolean
  preFiltered?: boolean
  browse?: boolean
  noResults?: string
  filterValue?: string
  placeholder?: string
  required?: boolean
  describedBy?: string
  invalid?: boolean
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  const selected = selectOnly && value ? choices.find((choice) => choice.value === value) : undefined
  const text = selectOnly ? query ?? selected?.label ?? '' : value
  const search = (selectOnly ? query ?? '' : filterValue ?? value).trim().toLocaleLowerCase()
  const filtered = !open && !browse ? [] : preFiltered ? choices :
    choices.filter(({ label, detail }) => `${label} ${detail ?? ''}`.toLocaleLowerCase().includes(search))
  const matches = grouped || preFiltered ? filtered : alphabetical(filtered, choice => choice.label)
  const expanded = matches.length > 0
  const combobox = selectOnly || preFiltered || choices.length > 0

  function close() {
    setOpen(false)
    setQuery(null)
    setActive(-1)
  }

  function choose(choice: Suggestion) {
    const commit = onPick ?? onChange
    commit(choice.value)
    close()
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      close()
    }
    if (event.key === 'Enter') {
      const picking = preFiltered || (selectOnly && query !== null)
      const match = matches[active] ?? (picking && matches.length === 1 ? matches[0] : undefined)
      if (match || picking) event.preventDefault()
      if (match) choose(match)
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && choices.length) {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      if (!expanded) return
      const index = event.key === 'ArrowDown' ? Math.min(active + 1, matches.length - 1) :
        active <= 0 ? matches.length - 1 : active - 1
      setActive(index)
      event.currentTarget.ownerDocument.getElementById(`${id}-option-${index}`)?.scrollIntoView({ block: 'nearest' })
    }
  }

  return (
    <div className="suggest-field">
      <label htmlFor={id}>{label}</label>
      <div className="suggest-control">
        <input id={id} role={combobox ? 'combobox' : undefined}
          aria-autocomplete={combobox ? 'list' : undefined} aria-expanded={combobox ? expanded : undefined}
          aria-controls={expanded ? `${id}-choices` : undefined}
          aria-activedescendant={expanded && matches[active] ? `${id}-option-${active}` : undefined}
          aria-describedby={describedBy} aria-invalid={invalid} autoComplete="off"
          placeholder={placeholder} required={required} value={text}
          onFocus={() => setOpen(true)} onClick={(event) => {
            if (selectOnly && query === null) event.currentTarget.select()
            setOpen(true)
          }}
          onChange={(event) => {
            const next = event.target.value
            setActive(-1)
            setOpen(true)
            if (selectOnly) setQuery(next)
            else onChange(next)
          }}
          onKeyDown={keyDown} onBlur={() => {
            close()
            onBlur?.()
          }} />
        {expanded && <ul id={`${id}-choices`} role="listbox" aria-label={`${label} suggestions`} className="suggest-list">
          {matches.map((option, index) => (
            <li id={`${id}-option-${index}`} key={option.value} data-value={option.value} role="option" aria-selected={active === index}
              onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)}>
              {option.label}{option.detail && <small>{option.detail}</small>}{option.price && <b className="option-price">{option.price}</b>}
            </li>
          ))}
        </ul>}
        {(open || browse) && !expanded && noResults && <p className="sheet-note" role="status">{noResults}</p>}
      </div>
    </div>
  )
}
