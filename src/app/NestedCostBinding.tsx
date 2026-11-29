import { useContext } from 'react'
import { tagDisplayName } from '../domain/bound-name'
import { packLockKey } from '../domain/sheet'
import type { ManualTag } from '../domain/sheet'
import { usesNestedCost } from '../library/build-cost'
import { coreReference } from '../library/core'
import { referenceCost, tagSnapshot } from '../library/reference'
import type { ReferenceParameter } from '../library/reference'
import { buildBindingNames } from './binding-suggestions'
import { SuggestInput } from './SuggestInput'
import { TagLibrariesContext } from './TagLibraries'
import { TagParameterInput } from './TagParameterInput'

export function NestedCostBinding({ parameter, value, nested, changeText, changeTag, suggestions = [], depth = 0 }: {
  parameter: Extract<ReferenceParameter, { kind: 'tag' }>
  value: string
  nested?: ManualTag
  suggestions?: readonly string[]
  changeText: (value: string) => void
  changeTag: (tag?: ManualTag) => void
  depth?: number
}) {
  const { bindings, installed, selected } = useContext(TagLibrariesContext)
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

  return (
    <div className="sheet-fields nested-binding">
      {!nested && <TagParameterInput parameter={parameter} value={value} suggestions={suggestions} onChange={changeText} />}
      {depth < 8 && <SuggestInput label="Choose Tag for X" value={selectedKey} choices={options} selectOnly
        placeholder={nested ? tagDisplayName(nested) : 'Choose a library Tag'}
        onChange={(key) => {
          const option = options.find(({ value }) => value === key)
          if (!option || option.definition.category === 'Function') return
          changeTag({ id: crypto.randomUUID(), label: option.label, category: option.definition.category,
            variables: option.definition.parameters.map(({ name }) => ({ name, value: '' })),
            reference: { ...option.pin, definitionId: option.definition.id, snapshot: tagSnapshot(option.definition, option.attribution) } })
        }} />}
      {nested && <>
        {!definition && <p className="sheet-note">Saved Tag · {tagDisplayName(nested)}. Its library version is unavailable.</p>}
        {definition?.parameters.map((field) => {
          const value = nested.variables.find(({ name }) => name === field.name)?.value ?? ''
          const onChange = (value: string) => changeTag({
            ...nested, variables: [...nested.variables.filter(({ name }) => name !== field.name), { name: field.name, value }],
          })
          return field.name === 'X' && field.kind === 'tag' && nested.reference?.packId === corePin.packId && usesNestedCost(definition.id)
            ? <NestedCostBinding key={field.name} parameter={field} value={value} nested={nested.nestedTag} depth={depth + 1}
              suggestions={buildBindingNames(field, definition, bindings)}
              changeText={onChange} changeTag={(tag) => {
                const next = { ...nested }
                if (tag) next.nestedTag = tag
                else {
                  if (nested.nestedTag) next.variables = [
                    ...nested.variables.filter(({ name }) => name !== 'X'), { name: 'X', value: tagDisplayName(nested.nestedTag) },
                  ]
                  delete next.nestedTag
                }
                changeTag(next)
              }} />
            : <TagParameterInput key={field.name} parameter={field} value={value} suggestions={buildBindingNames(field, definition, bindings)} onChange={onChange} />
        })}
        <button type="button" className="secondary-button" onClick={() => changeTag()}>Use Text for X</button>
      </>}
    </div>
  )
}
