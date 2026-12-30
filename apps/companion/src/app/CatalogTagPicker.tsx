import { inheritanceTag, summonConflict } from '@mutts/core/library/summon-flaws'
import { SheetIcon } from './SheetIcon'
import { TagLibrariesContext } from './TagLibraries'
import { useContext, useEffect, useId, useRef, useState } from 'react'
import type { ManualTag, SkillFunction, TagCategory } from '@mutts/core/domain/sheet'
import { coreReference } from '../library/core'
import { canUseTagDefinition, findTags, referenceCost, tagSnapshot } from '@mutts/core/library/reference'
import { buildTagChoice } from '@mutts/core/library/build-tag-choices'
import { alreadyAddedTag } from './build-tag-duplicates'
import { rankedMatches } from './ReferenceGroup'


const { manifest } = coreReference
const coreTags = coreReference.tags.map((tag) => ({
  ...tag,
  optionId: tag.id,
  pin: { packId: manifest.id, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision },
  attribution: `${manifest.source.title} by ${manifest.source.attribution} · ${manifest.source.license} · Formatting adapted`,
}))

export function CatalogTagPicker({
  categories, functionTag, flaw = false, subordinate = false, existingTags = [], buttonLabel = 'Add Tag', customButtonLabel = 'Add Custom Tag', onCopy, onAddCustom,
}: {
  categories: readonly TagCategory[]
  existingTags?: readonly ManualTag[]
  subordinate?: boolean
  functionTag?: SkillFunction
  buttonLabel?: string
  customButtonLabel?: string
  onCopy: (tag: ManualTag) => void
  flaw?: boolean
  onAddCustom: (category?: TagCategory) => string
}) {
  const section = useId()
  const { focusNewTag } = useContext(TagLibrariesContext)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<TagCategory | ''>('')
  const trigger = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLElement>(null)
  useEffect(() => {
    if (open) {
      if (matchMedia('(pointer: coarse)').matches) trigger.current?.scrollIntoView({block:'nearest'})
      else picker.current?.querySelector('input')?.focus()
    }
  }, [open])

  const eligible = coreTags.filter((tag) => !(subordinate && inheritanceTag(tag.id)) && canUseTagDefinition(tag, categories, functionTag) &&
    (!functionTag || buildTagChoice(tag, functionTag, existingTags, subordinate)))
  const availableCategories = categories.filter((item) => eligible.some((tag) => tag.category === item))
  const activeCategory = availableCategories.find((item) => item === category) ?? ''
  const candidates = rankedMatches(findTags(eligible, query, activeCategory, ''), query)
  if (!query.trim() && !activeCategory) {
    const order: readonly string[] = categories
    candidates.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category))
  }
  function add(selected: typeof coreTags[number]) {
    if (summonConflict(selected.id, existingTags) || alreadyAddedTag(selected, existingTags) || selected.category === 'Function') return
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
  }

  return <div className="tag-picker">
    <header className="editor-section-head"><h4>Tag Selection</h4>
      <button type="button" ref={trigger} className="secondary-button icon-button" aria-expanded={open}
        onMouseDown={e=>{
          // Sorting a newly edited Tag on blur can move this button before click.
          if (document.activeElement?.closest('.tag-editor')) e.preventDefault()
        }}
        aria-controls={open ? section : undefined} onClick={() => open ? close() : setOpen(true)}>
        {open ? 'Close Tag Selection' : <><SheetIcon name="Plus" />{buttonLabel}</>}
      </button>
    </header>
    {open && <section ref={picker} id={section} className="catalog-chooser" aria-label="Add a Tag from the library"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          close()
          trigger.current?.focus()
        }
      }}>
      <div className="catalog-inputs">
        <label>Search Tags<input type="search" aria-label="Search Library Tags" placeholder="Name or rule text"
          value={query} onChange={event => setQuery(event.target.value)} /></label>
        {availableCategories.length > 1 && <label>Category
          <select aria-label="Tag Category" value={activeCategory} onChange={event =>
            setCategory(availableCategories.find(item => item === event.target.value) ?? '')}>
            <option value="">All Categories</option>
            {availableCategories.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>}
      </div>
      <button type="button" className="text-button" onClick={() => {
        const id = onAddCustom(flaw && activeCategory==='Bane'?'Bane':undefined)
        focusNewTag?.(id)
        close()
      }}>{flaw && activeCategory==='Bane'?(existingTags.some(t=>t.category==='Bane')?'Replace with Custom Bane':'Add Custom Bane Tag'):customButtonLabel}</button>
      {!candidates.length && <p>No matching Tags</p>}
      {candidates.map(tag => {
        const conflict = summonConflict(tag.id, existingTags)
        const taken = conflict || alreadyAddedTag(tag, existingTags)
        const repeat = existingTags.some(t => t.reference?.definitionId === tag.id)
        return <div className="tag-option" data-value={tag.id} key={tag.id}>
          <details><summary><strong>{tag.label}</strong><small>{tag.category}</small><small>{referenceCost(tag)}</small></summary>
            <p>{tag.ruleText ?? tag.summary}</p></details>
          <button type="button" className="secondary-button" disabled={!!taken} aria-description={conflict?'Incompatible':taken?'Already Added':undefined}
            onClick={() => add(tag)}>{conflict ? 'Incompatible' : taken ? 'Added' : flaw && tag.category==='Bane' && existingTags.some(t=>t.category==='Bane')?'Replace Bane':repeat ? 'Add Another' : 'Add'}</button>
        </div>
      })}
    </section>}
  </div>
}
