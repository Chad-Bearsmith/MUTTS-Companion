import type { TagChoice } from '@mutts/core/library/text-entry'

export function TagChoices({ choices, onChoose }: { choices: TagChoice[]; onChoose: (key: string, value: string) => void }) {
  return choices.map(({ key, label, selected, options }) => <label className="sheet-fields definition-choice" key={key}>{label}
    <select aria-label={label} value={selected} onChange={event => onChoose(key, event.currentTarget.value)}>
      <option value="">Choose a Definition</option>
      {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  </label>)
}
