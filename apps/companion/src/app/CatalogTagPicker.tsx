import { useContext, useId, useState } from 'react'
import { packLockKey } from '@mutts/core/domain/sheet'
import type { ManualTag, SkillFunction, TagCategory } from '@mutts/core/domain/sheet'
import { coreReference } from '../library/core'
import { canUseTagDefinition, findTags, referenceCost, tagSnapshot } from '@mutts/core/library/reference'
import { TagLibrariesContext } from './TagLibraries'
import { SuggestInput } from './SuggestInput'

const { manifest } = coreReference
const coreTags = coreReference.tags.map((tag) => ({
  ...tag,
  optionId: tag.id,
  pin: { packId: manifest.id, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision },
  attribution: `${manifest.source.title} by ${manifest.source.attribution} · ${manifest.source.license} · Formatting adapted`,
  packLabel: '',
}))

export function CatalogTagPicker({
  categories, functionTag, buttonLabel = 'Add Tag', customButtonLabel = 'Add Custom Tag', onCopy, onAddCustom,
}: {
  categories: readonly TagCategory[]
  functionTag?: SkillFunction
  buttonLabel?: string
  customButtonLabel?: string
  onCopy: (tag: ManualTag) => void
  onAddCustom: () => void
}) {
  const section = useId()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<TagCategory | ''>('')
  const [selection, setSelection] = useState('')
  const libraries = useContext(TagLibrariesContext)
  const localTags = libraries.selected.flatMap(({ manifest, tags }) => {
    const { packId, contentVersion, rulesRevision, displayName, source } = manifest
    const pin = { packId, contentVersion, rulesRevision }
    return tags.map((tag) => ({
      ...tag,
      optionId: `${packLockKey(pin)}/${tag.id}`,
      pin,
      attribution: `${source.title} by ${source.attribution} · ${source.license}`,
      packLabel: `${displayName} ${contentVersion}`,
    }))
  })
  const eligible = [...coreTags, ...localTags].filter((tag) => canUseTagDefinition(tag, categories, functionTag))
  const availableCategories = categories.filter((item) => eligible.some((tag) => tag.category === item))
  const activeCategory = availableCategories.find((item) => item === category) ?? ''
  const candidates = findTags(eligible, query, activeCategory, '')
  const selected = candidates.find(({ optionId }) => optionId === selection)

  function copy() {
    if (!selected || selected.category === 'Function') return
    onCopy({
      id: crypto.randomUUID(),
      label: selected.label,
      category: selected.category,
      variables: selected.parameters.map(({ name }) => ({ name, value: '' })),
      reference: {
        ...selected.pin,
        definitionId: selected.id,
        snapshot: tagSnapshot(selected, selected.attribution),
      },
    })
    setOpen(false)
    setQuery('')
    setCategory('')
    setSelection('')
  }

  return (
    <div className="sheet-fields">
      <div className="tag-add-actions">
        <button type="button" className="secondary-button" aria-controls={section} aria-expanded={open}
          onClick={() => setOpen((visible) => !visible)}
        >{buttonLabel}</button>
        <button type="button" className="secondary-button" onClick={onAddCustom}>{customButtonLabel}</button>
      </div>
      {open && (
        <section id={section} className="panel sheet-fields" aria-label="Copy a Tag from the library">
          <label>Tag Category
            <select value={activeCategory} onChange={(event) => {
              setCategory(availableCategories.find((item) => item === event.target.value) ?? '')
              setSelection('')
            }}>
              <option value="">All categories</option>
              {availableCategories.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <SuggestInput label="Search Library Tags" value={query} preFiltered noResults="No matching Tags"
            choices={candidates.map((tag) => ({
              value: tag.optionId, label: tag.label,
              detail: [tag.category, referenceCost(tag), tag.contexts.includes('Reward') ? 'Reward' : '', tag.packLabel].filter(Boolean).join(' · '),
            }))}
            onChange={(value) => {
              setQuery(value)
              setSelection('')
            }}
            onPick={(optionId) => {
              const tag = candidates.find((candidate) => candidate.optionId === optionId)
              if (!tag) return
              setQuery(tag.label)
              setSelection(optionId)
            }} />
          {selected && <p>{selected.ruleText ?? selected.summary}</p>}
          <button type="button" className="primary-button" disabled={!selected} onClick={copy}>Copy Tag to Build</button>
          <p className="sheet-note">The Tag stays linked to this library version. Fill in the variables to complete its name.</p>
        </section>
      )}
    </div>
  )
}
