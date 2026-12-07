import { SheetIcon } from './SheetIcon'
import { TagLibrariesContext } from './TagLibraries'
import { useContext, useEffect, useId, useRef, useState } from 'react'
import type { ManualTag, SkillFunction, TagCategory } from '@mutts/core/domain/sheet'
import { coreReference } from '../library/core'
import { canUseTagDefinition, findTags, referenceCost, tagSnapshot } from '@mutts/core/library/reference'
import { buildTagChoice } from '@mutts/core/library/build-tag-choices'
import { alreadyAddedTag } from './build-tag-duplicates'
import { rankedMatches } from './ReferenceGroup'
import { SuggestInput } from './SuggestInput'

const { manifest } = coreReference
const coreTags = coreReference.tags.map((tag) => ({
  ...tag,
  optionId: tag.id,
  pin: { packId: manifest.id, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision },
  attribution: `${manifest.source.title} by ${manifest.source.attribution} · ${manifest.source.license} · Formatting adapted`,
}))

export function CatalogTagPicker({
  categories, functionTag, subordinate = false, existingTags = [], buttonLabel = 'Add Tag', customButtonLabel = 'Add Custom Tag', onCopy, onAddCustom,
}: {
  categories: readonly TagCategory[]
  existingTags?: readonly ManualTag[]
  subordinate?: boolean
  functionTag?: SkillFunction
  buttonLabel?: string
  customButtonLabel?: string
  onCopy: (tag: ManualTag) => void
  onAddCustom: () => string
}) {
  const section = useId()
  const { focusNewTag } = useContext(TagLibrariesContext)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<TagCategory | ''>('')
  const [selection, setSelection] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLElement>(null)
  useEffect(() => {
    if (open) {
      const first = matchMedia('(pointer: coarse)').matches ? 'h4' : 'input'
      picker.current?.querySelector<HTMLElement>(first)?.focus()
    }
  }, [open])

  const eligible = coreTags.filter((tag) => canUseTagDefinition(tag, categories, functionTag) &&
    (!functionTag || buildTagChoice(tag, functionTag, existingTags, subordinate)))
  const availableCategories = categories.filter((item) => eligible.some((tag) => tag.category === item))
  const activeCategory = availableCategories.find((item) => item === category) ?? ''
  const candidates = rankedMatches(findTags(eligible, query, activeCategory, ''), query)
  if (!query.trim() && !activeCategory) {
    const order: readonly string[] = categories
    candidates.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category))
  }
  const selected = candidates.find(({ optionId }) => optionId === selection)

  const alreadyAdded = selected && alreadyAddedTag(selected, existingTags)

  function add() {
    if (!selected || alreadyAdded || selected.category === 'Function') return
    const id = crypto.randomUUID()
    focusNewTag?.(id)
    onCopy({
      id,
      label: selected.label,
      category: selected.category,
      variables: selected.parameters.map(({ name }) => ({ name, value: '' })),
      reference: {
        ...selected.pin,
        definitionId: selected.id,
        snapshot: tagSnapshot(selected, selected.attribution),
      },
    })
    close()
  }

  function close() {
    setOpen(false)
    setQuery('')
    setCategory('')
    setSelection('')
  }

  return <div className="tag-picker">
    {!open && <button type="button" ref={trigger} className="secondary-button icon-button" aria-expanded={false}
      onClick={() => setOpen(true)}><SheetIcon name="Plus" />{buttonLabel}</button>}
    {open && <section ref={picker} id={section} className="catalog-chooser" aria-label="Add a Tag from the library"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          close()
          requestAnimationFrame(() => trigger.current?.focus())
        }
      }}>
      <header><h4 tabIndex={-1}><SheetIcon name="Tag" />{buttonLabel}</h4>
        <div className="picker-header-actions">
          <button type="button" className="secondary-button" onClick={() => {
            const id = onAddCustom()
            focusNewTag?.(id)
            close()
          }}>{customButtonLabel}</button>
          <button type="button" className="secondary-button close-picker" aria-label="Close Tag chooser"
            onClick={() => { close(); requestAnimationFrame(() => trigger.current?.focus()) }}>×</button>
        </div>
      </header>
      <div className="catalog-inputs">
        {availableCategories.length > 1 && <label>Tag Category
          <select value={activeCategory} onChange={event => {
            setCategory(availableCategories.find(item => item === event.target.value) ?? '')
            setSelection('')
          }}>
            <option value="">All categories</option>
            {availableCategories.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>}
        <SuggestInput label="Search Library Tags" value={query} preFiltered browse={!selected} noResults="No matching Tags"
          placeholder="Search by name or rule"
          choices={candidates.map(tag => ({ value: tag.optionId, label: tag.label, price: referenceCost(tag),
            detail: tag.category + (tag.contexts.includes('Reward') ? ' · Reward' : '') }))}
          onChange={value => { setQuery(value); setSelection('') }}
          onPick={optionId => {
            const tag = candidates.find(candidate => candidate.optionId === optionId)
            if (tag) { setQuery(tag.label); setSelection(optionId) }
          }} />
      </div>
      {selected && <article className="tag-preview" aria-label={selected.label + ' rule and cost'}>
        <header><strong>{selected.label}</strong><b>{referenceCost(selected)}</b></header>
        <p>{selected.ruleText ?? selected.summary}</p>
        {!!selected.parameters.length && <small>Variables to complete · {selected.parameters.map(parameter => parameter.name).join(', ')}</small>}
      </article>}
      <div className="picker-actions">
        <button type="button" className="primary-button" disabled={!selected || alreadyAdded}
          aria-describedby={alreadyAdded ? section + '-already-added' : undefined} onClick={add}>Add Tag</button>
        {alreadyAdded && <small id={section + '-already-added'} className="sheet-note">Already Added</small>}
      </div>
    </section>}
  </div>
}
