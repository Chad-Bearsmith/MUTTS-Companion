import { useId } from 'react'
import { hasTagBinding } from '@mutts/core/library/reference'
import type { ReferenceParameter } from '@mutts/core/library/reference'
import { SuggestInput, textSuggestions } from './SuggestInput'

export function TagParameterInput({ parameter, value, suggestions, onChange }: {
  parameter: ReferenceParameter
  value: string
  suggestions: readonly string[]
  onChange: (value: string) => void
}) {
  const helpId = useId()
  let choices: string[] = []
  let help: string
  if (parameter.kind === 'integer') {
    const { minimum, maximum, description } = parameter
    if (minimum !== null && maximum !== null) {
      help = `${description}. Whole number from ${minimum} to ${maximum}.`
      // Keep the choices practical on a phone. Larger ranges can use text entry.
      if (maximum - minimum <= 20) {
        choices = Array.from({ length: maximum - minimum + 1 }, (_, index) => String(minimum + index))
      }
    } else {
      help = `${description}. Enter a whole number and see the Tag rule for any limits.`
    }
  } else if (parameter.kind === 'tag') {
    help = `Enter a ${parameter.categories.join(' or ')} Tag as text. See the rule for any nested variables.`
  } else {
    help = parameter.description
  }

  const invalid = Boolean(value) && !hasTagBinding(value.trim(), parameter)
  return (
    <div className="tag-parameter-field">
      {choices.length > 0 ? (
        <label>Variable {parameter.name}
          <select value={value} aria-describedby={helpId} aria-invalid={invalid} onChange={(event) => onChange(event.target.value)}>
            <option value="">Select a value</option>
            {value && !choices.includes(value) && <option value={value}>Saved value: {value}</option>}
            {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
          </select>
        </label>
      ) : (
        <SuggestInput label={`Variable ${parameter.name}`} value={value} choices={textSuggestions(suggestions)}
          describedBy={helpId} invalid={invalid} onChange={onChange} />
      )}
      <p id={helpId} className="sheet-note">{help}</p>
    </div>
  )
}
