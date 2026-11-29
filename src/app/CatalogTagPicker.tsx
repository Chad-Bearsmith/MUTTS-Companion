import { useId, useState } from 'react'
import type { ManualTag, SkillFunction, TagCategory } from '../domain/sheet'
import { coreReference } from '../library/core'
import { findTags, referenceCost } from '../library/reference'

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
  const eligible = coreReference.tags.filter((tag) =>
    tag.category !== 'Function' && categories.includes(tag.category) &&
    (functionTag
      ? (tag.contexts.includes('Skill') || tag.contexts.includes('Reward')) &&
        (!tag.functions || tag.functions.includes(functionTag))
      : tag.contexts.includes('Flaw')),
  )
  const availableCategories = categories.filter((item) => eligible.some((tag) => tag.category === item))
  const activeCategory = availableCategories.find((item) => item === category) ?? ''
  const candidates = findTags(eligible, query, activeCategory, '')
  const selected = candidates.find(({ id }) => id === selection)

  function copy() {
    if (!selected || selected.category === 'Function') return
    const { id, contentVersion, rulesRevision, source } = coreReference.manifest
    onCopy({
      id: crypto.randomUUID(),
      label: selected.label,
      category: selected.category,
      variables: selected.parameters.map(({ name }) => ({ name, value: '' })),
      reference: {
        packId: id,
        contentVersion,
        rulesRevision,
        definitionId: selected.id,
        snapshot: {
          label: selected.label,
          description: selected.ruleText ?? selected.summary ?? '',
          section: selected.section,
          printedCost: referenceCost(selected),
          attribution: `${source.title} by ${source.attribution} · ${source.license} · Formatting adapted`,
        },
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
          <label>Search library Tags
            <input type="search" value={query} onChange={(event) => {
              setQuery(event.target.value)
              setSelection('')
            }} />
          </label>
          <label>Tag category
            <select value={activeCategory} onChange={(event) => {
              setCategory(availableCategories.find((item) => item === event.target.value) ?? '')
              setSelection('')
            }}>
              <option value="">All categories</option>
              {availableCategories.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>
          <label>Library Tag
            <select value={selected?.id ?? ''} onChange={(event) => setSelection(event.target.value)}>
              <option value="">{candidates.length ? 'Select a Tag' : 'No matching Tags'}</option>
              {candidates.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.label} · {tag.category} · {referenceCost(tag)}{tag.contexts.includes('Reward') ? ' · Reward' : ''}
                </option>
              ))}
            </select>
          </label>
          {selected && <p>{selected.ruleText ?? selected.summary}</p>}
          <button type="button" className="primary-button" disabled={!selected} onClick={copy}>Copy Tag to Build</button>
          <p className="sheet-note">The Tag stays linked to this library version. You can edit its display label and fill in its variables.</p>
        </section>
      )}
    </div>
  )
}
