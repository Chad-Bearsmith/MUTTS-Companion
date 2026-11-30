import { useContext, useId } from 'react'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { packLockKey } from '@mutts/core/domain/sheet'
import type { ManualTag } from '@mutts/core/domain/sheet'
import { usesNestedCost } from '@mutts/core/library/build-cost'
import { coreReference } from '../library/core'
import { referenceCost, tagSnapshot } from '@mutts/core/library/reference'
import type { ReferenceParameter } from '@mutts/core/library/reference'
import { buildBindingNames } from './binding-suggestions'
import { SuggestInput } from './SuggestInput'
import { TagLibrariesContext } from './TagLibraries'
import { TagParameterInput } from './TagParameterInput'

export function withNestedBinding(tag: ManualTag, value: string, nestedTag?: ManualTag): ManualTag {
  const next = { ...tag, variables: [
    ...tag.variables.filter(({ name }) => name !== 'X'), { name: 'X', value: nestedTag ? tagDisplayName(nestedTag) : value },
  ] }
  if (nestedTag) next.nestedTag = nestedTag
  else delete next.nestedTag
  return next
}

export function NestedCostBinding({ parameter, value, nested, onChange, suggestions = [], depth = 0 }: {
  parameter: Extract<ReferenceParameter, { kind: 'tag' }>
  value: string
  nested?: ManualTag
  suggestions?: readonly string[]
  onChange: (value: string, tag?: ManualTag) => void
  depth?: number
}) {
  const { bindings, installed, selected } = useContext(TagLibrariesContext)
  const helpId = useId()
  const { manifest } = coreReference
  const corePin = { packId: manifest.id, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision }
  const sourceName = (source: { title: string; attribution?: string }) => `${source.title} by ${source.attribution ?? 'the author'}`
  const sources = [
    { pin: corePin, tags: coreReference.tags, name: manifest.name, attribution: sourceName(manifest.source), available: true },
    ...installed.map(({ manifest: { packId, contentVersion, rulesRevision, displayName, source }, tags }) => {
      const pin = { packId, contentVersion, rulesRevision }
      return { pin, tags, name: displayName, attribution: sourceName(source),
        available: selected.some(({ manifest }) => packLockKey(manifest) === packLockKey(pin)) }
    }),
  ]
  const options = sources.flatMap(({ pin, tags, name, attribution, available }) => tags.flatMap((definition) => {
    const key = `${packLockKey(pin)}/${definition.id}`
    const saved = nested?.reference && packLockKey(nested.reference) === packLockKey(pin) && nested.reference.definitionId === definition.id
    if (definition.category === 'Function' || !parameter.categories.includes(definition.category) ||
      !definition.contexts.some((context) => context !== 'Flaw') || definition.cost.kind === 'inherent' || definition.cost.unit !== 'BP' ||
      (!available && !saved)) return []
    return [{ definition, pin, attribution, value: key, label: definition.label,
      detail: `${definition.category} · ${referenceCost(definition)} · ${name} ${pin.contentVersion}` }]
  }))
  const selectedKey = nested?.reference ? `${packLockKey(nested.reference)}/${nested.reference.definitionId}` : ''
  const definition = options.find(({ value }) => value === selectedKey)?.definition
  const shownValue = nested ? tagDisplayName(nested) : value
  const libraryChoices = depth < 8 ? options : []
  const libraryLabels = new Set(libraryChoices.map(({ label }) => label.toLocaleLowerCase()))
  const textChoices = [...new Set(suggestions)].filter((label) => !libraryLabels.has(label.toLocaleLowerCase()))
    .map((label) => ({ value: `text:${label}`, label, detail: 'Use as text' }))
  const useText = { value: 'use-current-text', label: 'Use Current Value as Text', detail: shownValue }

  function pick(key: string) {
    if (key === selectedKey) return
    const option = libraryChoices.find(({ value }) => value === key)
    if (option && option.definition.category !== 'Function') {
      onChange(option.label, {
        id: crypto.randomUUID(), label: option.label, category: option.definition.category,
        variables: option.definition.parameters.map(({ name }) => ({ name, value: '' })),
        reference: { ...option.pin, definitionId: option.definition.id, snapshot: tagSnapshot(option.definition, option.attribution) },
      })
    } else if (key === useText.value) {
      onChange(shownValue)
    } else {
      const text = textChoices.find(({ value }) => value === key)
      if (text) onChange(text.label)
    }
  }

  return (
    <div className="sheet-fields nested-binding">
      <SuggestInput label="Variable X" value={shownValue} filterValue={nested ? '' : undefined}
        choices={[...libraryChoices, ...textChoices, ...(nested ? [useText] : [])]}
        describedBy={helpId} onChange={onChange} onPick={pick} />
      <p id={helpId} className="sheet-note">Choose a {parameter.categories.join(' or ')} Tag from the library or enter it as text.</p>
      {nested && <>
        {!definition && <p className="sheet-note">Saved Tag · {tagDisplayName(nested)}. Its library version is unavailable.</p>}
        {definition?.parameters.map((field) => {
          const value = nested.variables.find(({ name }) => name === field.name)?.value ?? ''
          return field.name === 'X' && field.kind === 'tag' && nested.reference?.packId === corePin.packId && usesNestedCost(definition.id)
            ? <NestedCostBinding key={field.name} parameter={field} value={value} nested={nested.nestedTag} depth={depth + 1}
              suggestions={buildBindingNames(field, definition, bindings)}
              onChange={(value, tag) => onChange(shownValue, withNestedBinding(nested, value, tag))} />
            : <TagParameterInput key={field.name} parameter={field} value={value} suggestions={buildBindingNames(field, definition, bindings)}
              onChange={(value) => onChange(shownValue, {
                ...nested, variables: [...nested.variables.filter(({ name }) => name !== field.name), { name: field.name, value }],
              })} />
        })}
      </>}
    </div>
  )
}
