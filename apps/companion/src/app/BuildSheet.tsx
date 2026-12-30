import { EntryContext } from './entry-context'
import { librarySkills } from '../domain/saved-entries'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { summonBinding } from '@mutts/core/library/summon-flaws'
import { refreshWhenNames } from '@mutts/core/library/official-rules'
import { whenBinding, whenChoices, whenHelp, whenIssue, whenValue, selectWhen } from '@mutts/core/library/flaw-events'
import { SheetDialog } from './SheetDialog'
import { ExportEntry, ImportEntries, SaveEntry } from './ItemExchange'
import { ActionButton } from './ActionButton'
import { SheetIcon } from './SheetIcon'
import { confirmAction } from './confirm-action'
import { flushSync } from 'react-dom'
import { pendingImprovements } from '../library/session-improvement'
import { Downtime } from './Downtime'
import { getCharacter, withIdentity } from '../storage/characters'
import { IdentityEditor } from './IdentityEditor'
import type { SheetIdentity } from '../storage/characters'
import { PlaySheet } from './PlaySheet'
import { CleanupButton } from './PlayControls'
import type { SessionChange } from '../library/session-improvement'
import type { SummaryFields } from './sheet-display'
import { NativeFields } from './NativeFields'
import type { FieldViews } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import { CharacterBuildProfile } from './CharacterBuildProfile'
import { SheetLayoutView } from './SheetLayoutView'
import type { SheetListRenderers } from './SheetLayoutView'
import { ImprovementMark } from './EffectAndCounters'
import { isEnemy, sheetTypeName, sheetTypeOptionKey } from '@mutts/core/domain/sheet-type'
import { sheetTypes } from './sheet-types'
import { EnemyBuild } from './EnemyBuild'
import { Check } from './Check'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { editEntity, emptyPlay, entityPlay } from '@mutts/core/domain/play'
import type { EntityPlay, PlayState } from '@mutts/core/domain/play'
import { independentInvestments } from '@mutts/core/library/build-profile'
import { sheetFlawMagnitude, skillBase, universalTotal } from '@mutts/core/library/skill-totals'
import { automaticCounters } from '@mutts/core/library/skill-trackers'
import { NumberDraftReset, PlayNumber, stepValue } from './PlayNumber'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ComponentProps, FormEvent, ReactNode, RefObject } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { categoryOrder, emptyIndependentBuild, emptySheet, skillFunctions, tagCategories } from '@mutts/core/domain/sheet'
import type { CharacterSheet, Flaw, IndependentBuild, IndependentSkill, ManualTag, Skill, SkillFunction, SubordinateSkill, TagCategory } from '@mutts/core/domain/sheet'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { skillCost, flawCost, editableTagCost, tagNeedsValue, canApproveTagCost, usesNestedCost, type CostBreakdown } from '@mutts/core/library/build-cost'
import { flawWarnings, skillWarnings } from '@mutts/core/library/build-warnings'
import { foundryTokenSettings } from '../library/foundry-token'
import { coreReference } from '../library/core'
import { findLinkedTag } from '@mutts/core/library/reference'
import { attachments, rewardPoints } from '@mutts/core/library/rewards'
import { BuildCostPreview } from './BuildCostPreview'
import { BuildWarnings } from './BuildWarnings'
import { newDuplicateTag } from './build-tag-duplicates'
import { CatalogTagPicker } from './CatalogTagPicker'
import { TagLibrariesContext } from './TagLibraries'
import { TagParameterInput } from './TagParameterInput'
import { NestedCostBinding, withNestedBinding } from './NestedCostBinding'
import { buildBindingNames, manualBindingNames } from './binding-suggestions'
import { SuggestInput, textSuggestions } from './SuggestInput'
import { useDraftNameOrder, useDraftOrder } from './alphabetical'
import { displayedTotal, flawLabel, orderedTags, skillLabel } from './sheet-display'
import { applyPlayChange, SheetValidationError, CharacterChangedError } from '../storage/characters'

type Change<T> = (value: T) => void
type DraftEvents = Pick<ComponentProps<'details'>, 'onFocus' | 'onBlur'>

function newTag(category: TagCategory | null = null): ManualTag {
  return { id: crypto.randomUUID(), label: '', category, variables: [] }
}

function selectFunction(skill: Skill, kind: SkillFunction): Skill {
  const { id, name, description, buildPoints, tags, layoutList } = skill
  const common = { id, name, description, buildPoints, tags, ...(layoutList && { layoutList }) }
  return kind === 'Passive'
    ? { ...common, function: kind, magnitude: null, remainder: null }
    : { ...common, function: kind, total: skill.function === 'Passive' ? null : skill.total }
}

function linkedFlaws(flaws: Flaw[], skills: Skill[]) {
  if (!flaws.some(f => f.tags.some(t => t.whenTarget?.id))) return flaws
  const copy = structuredClone(flaws)
  return refreshWhenNames(skills, copy) ? copy : flaws
}

function updateEntry<T extends { id: string }>(entries: T[], entry: T): T[] {
  return entries.map((current) => current.id === entry.id ? entry : current)
}

// Sheet updates share every unchanged branch, including embedded art and Tag snapshots.
function sameDraft(first: unknown, second: unknown): boolean {
  if (first === second) return true
  if (!first || !second || typeof first !== 'object' || typeof second !== 'object') return false
  const keys = Object.keys(first)
  return keys.length === Object.keys(second).length && keys.every(key =>
    Object.hasOwn(second, key) && sameDraft(Reflect.get(first, key), Reflect.get(second, key)))
}

function PointField({ label, value, onChange, shortLabel }: { label: string; shortLabel?:string; value: number | null; onChange: Change<number | null> }) {
  return <PlayNumber shortLabel={shortLabel} onClear={() => onChange(null)} label={label} value={value} onChange={onChange}
    onStep={(delta) => onChange(stepValue(value ?? 0, delta))} />
}

function focusVisible(control: HTMLElement | null | undefined) {
  control?.focus({ preventScroll: true })
  control?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function TagFields({ categoryLabel, tag, categories, onChange, onRemove, draftEvents, reviewSelfOnly = false }: {
  tag: ManualTag
  categories?: readonly TagCategory[]
  onChange: Change<ManualTag>
  onRemove: () => void
  draftEvents?: DraftEvents
  categoryLabel?: string | null
  reviewSelfOnly?: boolean
}) {
  const { reference } = tag
  const { bindings } = useContext(TagLibrariesContext)
  const definition = findLinkedTag(coreReference, tag)
  const parameters = definition?.parameters ?? []
  const cost = editableTagCost(coreReference, tag)
  const creditCaption = definition?.contexts.includes('Reward') ? 'GM approved this Tag' : 'Approved Cost'
  const confirmCredit = canApproveTagCost(definition, tag, reviewSelfOnly)
  // A backup can omit a binding. Show an empty field until the player enters a value.
  const variables = [...tag.variables, ...parameters
    .filter((parameter) => !tag.variables.some(({ name }) => name === parameter.name))
    .map(({ name }) => ({ name, value: '' }))]

  const hint = [tagNeedsValue(coreReference, tag) && 'Needs Value', confirmCredit && !tag.creditConfirmed && 'Needs Approval']
    .filter(Boolean).join(' · ')

  function changeVariable(index: number, variable: ManualTag['variables'][number]) {
    const next = [...tag.variables]
    if (index < next.length) next[index] = variable
    else next.push(variable)
    onChange({ ...tag, variables: next })
  }

  return (
    <div className="tag-card"><details id={'build-tag-' + tag.id} className="sheet-item tag-editor" {...draftEvents}>
      <summary aria-description={hint || undefined} aria-label={tagDisplayName(tag) || 'New Tag'}>
        <small>{categoryLabel ?? tag.category}</small><strong><span>{tagDisplayName(tag) || 'New Tag'}</span>{hint && <small> {hint}</small>}</strong>
        <small>{cost == null ? reference?.snapshot.printedCost ?? '—' : cost + (categories?.includes('Flaw') || !categories ? ' FP' : ' BP')}</small>
      </summary>
      <fieldset className="tag-fields sheet-fields">
        <legend>{tag.category === 'Bane' && !categories ? 'Bane Tag' : 'Tag'}</legend>
        {reference ? <>
          <div className="linked-facts">
            <div className="linked-origin">
              <span className="tag-origin"><SheetIcon name="Library" />Library · {tag.category ?? 'Tag'}</span>
              <button type="button" className="secondary-button unlink-tag" onClick={async () => {
                if (!await confirmAction('Unlink Tag', 'Make this a custom Tag on this sheet? Its label, category, cost, and variables will be kept.')) return
                const { id, label, category, variables } = tag
                onChange({ id, label, category, variables: tag.nestedTag
                  ? [...variables.filter(({ name }) => name !== 'X'), { name: 'X', value: tagDisplayName(tag.nestedTag) }]
                  : variables, cost })
                requestAnimationFrame(() => focusVisible(document.getElementById('build-tag-' + tag.id)?.querySelector('summary')))
              }}>Unlink Tag</button>
            </div>
            <span>Cost <output aria-label="Cost">{cost ?? reference.snapshot.printedCost}</output></span>
          </div>
          <p className="tag-rule">{reference.snapshot.description}</p>
        </> : <>
          <div className="editor-identity">
            <label>Name<input required value={tag.label} onChange={event => onChange({ ...tag, label: event.target.value })} /></label>
            {categories && <label>Category<select value={tag.category ?? ''} onChange={event => {
              const category = tagCategories.find(item => item === event.target.value) ?? null
              onChange({ ...tag, category })
            }}>
              <option value="">Custom or uncategorized</option>
              {categories.map(category => <option key={category}>{category}</option>)}
            </select></label>}
          </div>
          <PlayNumber onClear={() => onChange({ ...tag, cost: null })} label="Cost" min={-Number.MAX_SAFE_INTEGER}
            value={cost} onChange={cost => onChange({ ...tag, cost })} />
        </>}
        {variables.map((variable, index) => {
          const parameter = parameters.find(({ name }) => name === variable.name)
          if (definition && parameter && !tag.variables.some((item, i) => i !== index && item.name === variable.name)) {
            if (parameter.name === 'X' && parameter.kind === 'tag' && reference?.packId === coreReference.manifest.id && usesNestedCost(definition.id)) {
              return <NestedCostBinding key={parameter.name} parameter={parameter} value={variable.value} nested={tag.nestedTag}
                suggestions={buildBindingNames(parameter, definition, bindings)}
                onChange={(value, nestedTag) => onChange(withNestedBinding(tag, value, nestedTag))} />
            }
            if (parameter.name==='X' && (whenBinding(definition.id) || summonBinding(definition.id))) {
              const summon=summonBinding(definition.id)
              const choices=whenChoices(bindings.skills,bindings.hasStamina,summon)
              const issue=whenIssue(variable.value,choices,tag.whenTarget)
              return <div className="tag-parameter-field" key="X">
                <SuggestInput label={summon?"Summon Skill (X)":"Skill or Tag (X)"} placeholder={summon?"Search Summon Skills…":"Search Skills or Tags…"} grouped
                  choices={choices} value={whenValue(tag,variable.value,choices)} invalid={!!issue}
                  onChange={value=>onChange(selectWhen(tag,value,choices))} />
                <p className="sheet-note">{issue||(summon?"Choose an [Independent] [Summon] Skill.":whenHelp)}</p>
              </div>
            }
            return <TagParameterInput key={parameter.name} parameter={parameter} value={variable.value}
              suggestions={buildBindingNames(parameter, definition, bindings)}
              onChange={(value) => changeVariable(index, { ...variable, value })} />
          }
          return (
            <fieldset className="tag-variable" key={index}>
              <legend>Variable {index + 1}</legend>
              <div className="sheet-grid">
                <label>Variable Name
                  <input required readOnly={Boolean(reference)} value={variable.name}
                    onChange={(event) => changeVariable(index, { ...variable, name: event.target.value })} />
                </label>
                <SuggestInput label="Variable Value" value={variable.value}
                  choices={textSuggestions(manualBindingNames(variable.name, bindings))}
                  onChange={(value) => changeVariable(index, { ...variable, value })} />
                {!reference && <ActionButton icon="Trash" label={'Remove Variable · ' + (variable.name || index + 1)} onClick={() =>
                  onChange({ ...tag, variables: tag.variables.filter((_, i) => i !== index) })
                } />}
              </div>
            </fieldset>
          )
        })}
        {confirmCredit && <Check disabled={cost === null && !tag.creditConfirmed} label={creditCaption} caption={creditCaption} checked={tag.creditConfirmed ?? false}
          onChange={(creditConfirmed) => onChange({ ...tag, creditConfirmed })} />}
        {!reference && <div className="backup-actions">
            <button type="button" className="secondary-button" onClick={() =>
              onChange({ ...tag, variables: [...tag.variables, { name: '', value: '' }] })
            }>Add Variable</button>
        </div>}
      </fieldset>
    </details>
    <ActionButton icon="Trash" label={'Remove Tag · ' + (tagDisplayName(tag) || 'New Tag')} className="remove-tag" onClick={event => {
      const section = event.currentTarget.closest('.editor-section')
      const rows = Array.from(section?.querySelectorAll<HTMLElement>('.tag-editor > summary') ?? [])
      const index = rows.findIndex(row => row.parentElement?.id === 'build-tag-' + tag.id)
      const next = rows[index + 1] ?? rows[index - 1]
      onRemove()
      requestAnimationFrame(() => focusVisible(next ?? section?.querySelector<HTMLElement>('.tag-picker button')))
    }} /></div>
  )
}

function TagCost({cost,open,toggle}:{cost:CostBreakdown;open:boolean;toggle:()=>void}){
  return <button type="button" className="editor-cost" aria-expanded={open} onClick={toggle}
    aria-label={'Cost Breakdown · '+(cost.total===null?'Table Review':cost.total+' '+cost.unit)}>
    Tag Cost<strong>{cost.total??'—'} {cost.unit} <small>{open?'▴':'▾'}</small></strong>
  </button>
}

function EntryIdentity({entry,children,action}:{entry:Skill|Flaw;children:ReactNode;action?:ReactNode}){
  const [editing,setEditing]=useState(!entry.name.trim())
  const kind='function' in entry?entry.function:'Flaw'
  const open = editing || !entry.name.trim()
  return <>
    <div className="entry-identity-summary">
      <div className="entry-identity-title">
        <strong>{entry.name || 'New ' + (kind === 'Flaw' ? 'Flaw' : 'Skill')}</strong>
        {action}
        <ActionButton icon="Build" label="Edit Name and Description" aria-expanded={open}
          disabled={!entry.name.trim()} onClick={() => setEditing(!open)} />
        <span className="tag-chips"><small className="function-tag">{kind}</small></span>
      </div>
      {!open && entry.description && <p>{entry.description}</p>}
    </div>
    {open && <section className="editor-section sheet-fields">{children}</section>}
  </>
}

function BuildEntryHeading({ name, kind, tags }: {
  name: string; kind: string; tags: ManualTag[]
}) {
  return <span className="ledger-name"><b>{name || (kind === 'Flaw' ? 'New Flaw' : 'New Skill')}</b>
    <span className="tag-chips"><small className="function-tag">{kind}</small>
      {tags.map(t=><small key={t.id}>{tagDisplayName(t)}</small>)}</span></span>
}

function TagList({ tags, categories, functionTag, cost, subordinate = false, flaw = false, onChange }: {
  tags: ManualTag[]
  categories: readonly TagCategory[]
  functionTag?: SkillFunction
  cost?: CostBreakdown
  flaw?: boolean
  subordinate?: boolean
  onChange: Change<ManualTag[]>
}) {
  const drafts = useDraftOrder<ManualTag>()
  return (
    <section className="editor-section">
      <header className="editor-section-head"><h4>Selected Tags <small>{tags.length}</small></h4></header>
      {orderedTags(tags, functionTag ? categoryOrder[functionTag] : categories, drafts.sortKey).map((tag, i, ordered) => (
        <TagFields categoryLabel={ordered[i-1]?.category===tag.category?'':tag.category} key={tag.id} tag={tag} categories={flaw && tag.category==='Bane'?undefined:flaw?['Flaw']:categories} reviewSelfOnly={cost?.lines.some(line => line.id === tag.id && line.needsCreditApproval)} draftEvents={drafts.events(tag)}
          onChange={(value) => onChange(updateEntry(tags, value))}
          onRemove={() => onChange(tags.filter(({ id }) => id !== tag.id))}
        />
      ))}
      <CatalogTagPicker categories={categories} functionTag={functionTag} subordinate={subordinate} existingTags={tags}
        flaw={flaw}
        onCopy={(tag) => onChange([...tags, tag])} onAddCustom={category => { const tag = newTag(category??(flaw?'Flaw':null)); onChange([...tags, tag]); return tag.id }}
      />
    </section>
  )
}

function confirmRemoveIndependentBuild(skill: Skill, hasPlayState: boolean) {
  const entity = skill.function === 'Independent' ? skill.entity : undefined
  if (hasPlayState) return confirmAction('Remove Subordinate Build', `Remove ${skill.name}’s subordinate build and play data?`)
  if (!entity || (!entity.skills.length && !entity.flaws.length && entity.flawAllowance === null &&
    !entity.art && entity.autonomousOverride === undefined && !entity.showStaticAddButtons)) return true
  return confirmAction('Remove Subordinate Build', `Remove the subordinate build for ${skill.name}? This also removes its Skills, Flaws, art, and settings from the character.`)
}

function SkillFields({ editRow, standalone, skill, sheet, focused, functions, subordinate, hasPlayState, editIndependent, onChange, onRemove, draftEvents, entryFields, nativeFields, arranged, summary }: {
  editRow:(id:string)=>void
  standalone?: boolean
  skill: Skill
  focused: boolean
  functions: readonly SkillFunction[]
  subordinate: boolean
  hasPlayState: boolean
  editIndependent: (id: string) => void
  onChange: Change<Skill>
  onRemove: () => void
  draftEvents: DraftEvents
  sheet: CharacterSheet
  entryFields?: ReactNode
  nativeFields?: NativeFieldSetting[]
  arranged?: boolean
  summary?: SummaryFields
}) {
  const [showCost,setShowCost]=useState(false)
  const Container = focused ? 'section' : 'details'
  const Heading = focused ? 'header' : 'summary'
  const independentAction = skill.function === 'Independent' &&
    <button type="button" className="secondary-button edit-independent" onClick={() => editIndependent(skill.id)}>Edit Independent</button>
  const cost = skillCost(coreReference, skill)
  const values = skillBase(skill, cost, sheet, 'display')
  const tags = orderedTags(skill.tags, categoryOrder[skill.function])
  const counters = automaticCounters([skill], [], coreReference)
  // Keep the original categorization selectable after a Function change.
  const categories = [...new Set([...categoryOrder[skill.function], ...skill.tags.flatMap(({ category }) => category ? [category] : [])])]
  const views: FieldViews = {
    name: (label) => <label>{label ?? 'Skill Name'}
      <input required value={skill.name} onChange={(event) => onChange({ ...skill, name: event.target.value })} />
    </label>,
    function: (label) => <label>{label ?? 'Function'}
      <select value={skill.function} onChange={async (event) => {
        const kind = functions.find((item) => item === event.target.value)
        if (kind && kind !== skill.function && await confirmRemoveIndependentBuild(skill, hasPlayState)) onChange(selectFunction(skill, kind))
      }}>
        {functions.map((kind) => <option key={kind}>{kind}</option>)}
      </select>
    </label>,
    bp: (label) => <PointField label={label ?? 'Build Points'} value={skill.buildPoints}
      onChange={(buildPoints) => onChange({ ...skill, buildPoints })} />,
    total: (label) => skill.function !== 'Passive' && <p>
      {label ?? (skill.function === 'Independent' ? 'Health' : 'Skill Total')} <strong>{values.total ?? '—'}</strong>
    </p>,
    magnitude: (label) => skill.function === 'Passive' && <p>{label ?? 'Static Magnitude'} <strong>{values.magnitude ?? '—'}</strong></p>,
    remainder: (label) => skill.function === 'Passive' && <p>{label ?? 'Remainder BP'} <strong>{values.remainder ?? '—'}</strong></p>,
    description: (label) => <label>{label ?? 'Description'}
      <textarea value={skill.description} onChange={(event) => onChange({ ...skill, description: event.target.value })} />
    </label>,
    tags: (label) => <>
      {label && <h3>{label}</h3>}
      <TagList tags={skill.tags} categories={categories} cost={cost} subordinate={subordinate} functionTag={skill.function} onChange={(tags) => {
        const next = { ...skill, tags }
        delete next.gmApprovedNegativeCost
        onChange(next)
      }} />
    </>,
    counters: (label) => counters.length > 0 && <>
      {label && <h3>{label}</h3>}
      {counters.map(({ id, name, resetTo, scope }) => <p className="sheet-note" key={id}>{name} counter · Maximum {resetTo} · {scope}</p>)}
    </>,
  }
  const costNote = !cost.result && (values.total !== null || values.magnitude !== null) &&
    <p className="sheet-note">Showing the previously saved value while costs are unresolved.</p>
  const review = <>
    <BuildCostPreview open={showCost} key={skill.id} cost={cost} tags={tags} award={skill.buildPoints === null ? undefined : amount =>
      onChange({ ...skill, buildPoints: rewardPoints(skill.buildPoints ?? 0, amount) })} />
    {(cost.approvalNeeded || skill.gmApprovedNegativeCost) &&
      <Check label="GM approved the negative Tag total" caption="GM approved the negative Tag total"
        checked={skill.gmApprovedNegativeCost ?? false} onChange={(gmApprovedNegativeCost) => onChange({ ...skill, gmApprovedNegativeCost })} />}
    <BuildWarnings warnings={skillWarnings(coreReference, skill, subordinate)} />
  </>
  views['tags-divider'] = views['review-divider'] = views['counters-divider'] = views['remove-divider'] =
    () => <hr className="sheet-divider" />
  views.review = () => review
  return (
    <><Container id={"build-skill-" + skill.id} className="sheet-item ledger-entry" {...draftEvents}>
      <Heading onClick={focused?undefined:e=>{e.preventDefault();editRow(skill.id)}} className="ledger-summary" tabIndex={focused ? -1 : undefined} aria-label={skillLabel(skill, tags, displayedTotal(values.total), values.magnitude, summary)}>
        <BuildEntryHeading name={skill.name} kind={skill.function} tags={tags} />
      </Heading>
      <div className="sheet-fields">
        <NativeFields section="skills" entryId={skill.id} mode="build" settings={nativeFields} views={views} defaults={(draw) => <>
          {focused&&<EntryIdentity entry={skill} action={independentAction}><div className="editor-identity">{draw('name')}{draw('function')}</div>{draw('description')}</EntryIdentity>}
          <div className="editor-points">{draw('bp')}<TagCost cost={cost} open={showCost} toggle={()=>setShowCost(!showCost)}/><div className="editor-result">{draw('total')}{draw('magnitude')}{draw('remainder')}</div></div>
          {costNote}{draw('review')}{draw('tags')}
          {counters.length > 0 && <section className="editor-section"><h4>Counters</h4>{draw('counters')}</section>}
        </>} />
        {(arranged || !!nativeFields?.length) && costNote}
        {entryFields}
        {!focused && independentAction}
      </div>
    </Container>
    {!standalone && !focused && <div className="remove-entry exchange-tools">
    <span className="entry-stat">{skill.buildPoints ?? '—'}<small>BP</small></span>
    <ActionButton icon="Trash" label={'Remove Skill · ' + (skill.name || 'New Skill')} onClick={onRemove} /></div>}</>
  )
}

function FlawFields({ editRow, subordinate, standalone, flaw, sheet, focused, onChange, onRemove, draftEvents, entryFields, nativeFields, summary }: {
  editRow:(id:string)=>void; standalone?: boolean; subordinate: boolean; focused: boolean; flaw: Flaw; sheet: CharacterSheet; onChange: Change<Flaw>; onRemove: () => void; draftEvents: DraftEvents; entryFields?: ReactNode; nativeFields?: NativeFieldSetting[]; summary?: SummaryFields
}) {
  const [showCost,setShowCost]=useState(false)
  const Container = focused ? 'section' : 'details'
  const Heading = focused ? 'header' : 'summary'
  const {bindings} = useContext(TagLibrariesContext)
  const cost = flawCost(coreReference, flaw)
  const magnitude = sheetFlawMagnitude(flaw, cost, sheet, 'display')
  const tags = orderedTags(flaw.tags, ['Flaw'])
  const views: FieldViews = {
    name: (label) => <label>{label ?? 'Flaw Name'}
      <input required value={flaw.name} onChange={(event) => onChange({ ...flaw, name: event.target.value })} />
    </label>,
    points: (label) => <PointField label={label ?? 'Flaw Points'} value={flaw.flawPoints} onChange={(flawPoints) => onChange({ ...flaw, flawPoints })} />,
    magnitude: (label) => <p>{label ?? 'Static Magnitude'} <strong>{magnitude ?? '—'}</strong>{magnitude !== null && cost.staticMagnitude === undefined && ' · Saved value'}</p>,
    description: (label) => <label>{label ?? 'Description'}
      <textarea value={flaw.description} onChange={(event) => onChange({ ...flaw, description: event.target.value })} />
    </label>,
    tags: (label) => <>
      {label && <h3>{label}</h3>}
      <TagList tags={flaw.bane?[...flaw.tags,flaw.bane]:flaw.tags} categories={['Flaw','Bane']} flaw subordinate={subordinate} onChange={entries=>{
        const bane=entries.filter(tag=>tag.category==='Bane').at(-1)??null
        onChange({...flaw,bane,tags:entries.filter(tag=>tag.category!=='Bane')})
      }}/>
    </>,
  }
  views['tags-divider'] = views['review-divider'] = views['remove-divider'] = () => <hr className="sheet-divider" />
  views.review = () => <>
    <BuildCostPreview open={showCost} cost={cost} tags={flaw.bane ? [...tags, flaw.bane] : tags} />
    <BuildWarnings warnings={flawWarnings(coreReference, flaw, bindings.skills, subordinate)} />
  </>
  return (
    <div className="build-entry"><Container id={"build-flaw-" + flaw.id} className="sheet-item ledger-entry flaw-editor" {...draftEvents}>
      <Heading onClick={focused?undefined:e=>{e.preventDefault();editRow(flaw.id)}} className="ledger-summary" tabIndex={focused ? -1 : undefined} aria-label={flawLabel(flaw, tags, magnitude, summary)}>
        <BuildEntryHeading name={flaw.name} kind="Flaw" tags={flaw.bane?[...tags,flaw.bane]:tags} />
      </Heading>
      <div className="sheet-fields">
        <NativeFields section="flaws" entryId={flaw.id} mode="build" settings={nativeFields} views={views} defaults={(draw) => <>
          {focused&&<EntryIdentity entry={flaw}>{draw('name')}{draw('description')}</EntryIdentity>}
          <div className="editor-points">{draw('points')}<TagCost cost={cost} open={showCost} toggle={()=>setShowCost(!showCost)}/><div className="editor-result">{draw('magnitude')}</div></div>
          {draw('review')}{draw('tags')}
        </>} />
        {entryFields}

      </div>
    </Container>
    {!standalone && !focused && <div className="remove-entry exchange-tools">
    <span className="entry-stat">{flaw.flawPoints ?? '—'}<small>FP</small></span>
    <ActionButton icon="Trash" label={'Remove Flaw · ' + (flaw.name || 'New Flaw')} onClick={async () => {
      if (await confirmAction('Remove Flaw', `Remove ${flaw.name.trim() || 'this unnamed Flaw'} from the sheet?`)) onRemove()
    }} /></div>}</div>
  )
}

// Browsers without field-sizing need a measurement when the text or width changes.
function fitDescription(input: HTMLTextAreaElement) {
  if (!input.clientWidth) return
  input.style.height = 'auto'
  const borders = input.offsetHeight - input.clientHeight
  input.style.height = input.scrollHeight + borders + 'px'
}

function BuildDescription({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (field.current && !CSS.supports('field-sizing: content')) fitDescription(field.current)
  }, [value])
  useEffect(() => {
    const input = field.current
    if (!input || CSS.supports('field-sizing: content')) return
    let width = 0
    const observer = new ResizeObserver(() => {
      if (width === input.clientWidth) return
      width = input.clientWidth
      fitDescription(input)
    })
    observer.observe(input)
    return () => observer.disconnect()
  }, [])

  return <details className="panel build-description">
    <summary>Description &amp; Notes</summary>
    <textarea ref={field} aria-label="Description & Notes" value={value} onChange={event => onChange(event.currentTarget.value)} />
  </details>
}

export function BuildSheet({ independentEditor, entryActions, libraryEntry, character, independentId, path, entryId: routeId, onIdentity, onFinish, onSave, onReload, onNavigate, onDirtyChange, enemyAction, flushBuildRef, doneHref }: {
  flushBuildRef: RefObject<null | ((leaving?: boolean) => Promise<boolean>)>
  doneHref: string
  character: Character
  independentId?: string
  independentEditor?: string
  entryActions?: ReactNode
  libraryEntry?: boolean
  path?: string
  entryId?: string
  enemyAction?: ReactNode
  onIdentity: (original: SheetIdentity, draft: SheetIdentity, revision?: number) => Promise<Character>
  onFinish: (base: Character, change: SessionChange) => Promise<Character>
  onSave: (base: Character, name: string, sheet: CharacterSheet, play?: PlayState) => Promise<Character>
  onReload: (record: Character) => Promise<Character | undefined>
  onNavigate: (destination: string) => void
  onDirtyChange: Change<boolean>
}) {
  const [localId,setLocalId]=useState<string>()
  const entryId=routeId??localId
  const [base, setBase] = useState(character)
  const [sheet, setSheet] = useState(() => character.sheet ?? emptySheet())
  const [original, setOriginal] = useState(sheet)
  const [draftPlay, setDraftPlay] = useState(character.play)
  const [reloadCount, setReloadCount] = useState(0)
  const latestBase = useRef(base)
  const inFlight = useRef<Promise<boolean> | null>(null)
  const typing = useRef(false)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')
  const dirty = !sameDraft(sheet, original) || !sameDraft(draftPlay, base.play)
  const independent = sheet.skills.find((skill): skill is IndependentSkill =>
    skill.function === 'Independent' && skill.id === independentId,
  )
  const entity = independent ? independent.entity ?? emptyIndependentBuild() : undefined
  const investments = entity && independentInvestments(entity)
  const { skills, flaws } = entity ?? sheet
  const focusedKind = skills.some(skill => skill.id === entryId) ? 'skills' : flaws.some(flaw => flaw.id === entryId) ? 'flaws' : null
  const functions = entity ? skillFunctions.filter((kind) => kind !== 'Independent') : skillFunctions
  const names = useDraftNameOrder()
  const [search, setSearch] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const invalidEntry = useRef(false)
  const newEntry = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!newEntry.current) return
    const entry = document.getElementById(newEntry.current)
    newEntry.current = null
    if (entry?.matches('section.ledger-entry') && invalidEntry.current) {
      invalidEntry.current = false
      const invalid = entry.querySelector<HTMLInputElement>('input:invalid')
      if (invalid) {
        const details = invalid.closest('details')
        if (details) details.open = true
        focusVisible(invalid)
      }
    }
    if (entry instanceof HTMLDetailsElement) {
      if (entry.classList.contains('tag-editor')) {
        focusVisible(entry.querySelector('summary'))
        return
      }
      if (!invalidEntry.current) {
        focusVisible(entry.querySelector('summary'))
        return
      }
      entry.open = true
      const invalid = invalidEntry.current && [...entry.querySelectorAll<HTMLInputElement>('input[required]')].find(input => !input.disabled && !input.value.trim())
      invalidEntry.current = false
      const target = invalid || entry.querySelector<HTMLElement>('input[required]:not(:disabled), .tag-variable input:not([readonly]), .suggest-control input, .tag-fields select:not(:disabled)') || entry.querySelector('summary')
      for (let parent = target?.closest('details'); parent; parent = parent.parentElement?.closest('details')) parent.open = true
      focusVisible(target)
    }
  })
  const [functionFilter, setFunctionFilter] = useState('')
  const [ledger, setLedger] = useState<'skills' | 'flaws'>(() => flaws.some(flaw => flaw.id === entryId) ? 'flaws' : 'skills')
  useEffect(() => {
    if (!entryId) return
    const entry = document.getElementById('build-skill-' + entryId) ?? document.getElementById('build-flaw-' + entryId)
    if (entry) {
      entry.querySelector<HTMLElement>('input[required]')?.focus({ preventScroll: true })
    }
  }, [entryId])

  const token = foundryTokenSettings(sheet)
  const state = entityPlay(draftPlay ?? emptyPlay(), independent?.id)
  const library = useContext(EntryContext)
  const parents = libraryEntry ? librarySkills(library?.saved ?? [],base.id) : sheet.skills
  const bindingSkills = independent ? availableSkills(parents, independent) : libraryEntry ? [...skills,...parents] : skills
  const bindings = {
    skills: bindingSkills, tags: [...bindingSkills.flatMap((skill) => skill.tags), ...flaws.flatMap(({ tags, bane }) => bane ? [...tags, bane] : tags)],
    effects: state.effects, hasStamina: !independent,
  }
  function updateSettings(state: EntityPlay) {
    setDraftPlay((current) => editEntity(current ?? emptyPlay(), independent?.id, () => state))
  }

  function universalRow(kind:'health'|'stamina',label:string) {
    const value=independent ? independent.buildPoints : universalTotal(sheet[kind])
    const total=independent
      ? skillBase(independent, skillCost(coreReference, independent), sheet, 'display').total
      : null
    return <div className="build-universal-row" role="group" aria-label={label}>
      {!enemy && !libraryEntry && <ImprovementMark buildRow skill={independent ?? {id:kind,name:label}}
        state={draftPlay?.root ?? emptyPlay().root}
        edit={change=>setDraftPlay(p=>editEntity(p??emptyPlay(),undefined,change))}
        blocked={independent?.tags.some(t=>findLinkedTag(coreReference,t)?.id.endsWith('.no-improvement'))} />}
      <b><SheetIcon name={kind==='health'?'Health':'Stamina'} />{label}</b>
      <PointField label="Build Points" shortLabel="BP" value={value}
        onChange={buildPoints=>setSheet(independent
          ? {...sheet,skills:updateEntry(sheet.skills,{...independent,buildPoints})}
          : {...sheet,[kind]:{total:null,buildPoints}})} />
      {independent && <span className="build-base-total"><strong>{total ?? '—'}</strong><small>Base Total</small></span>}
    </div>
  }

  function updateEntity(next: IndependentBuild) {
    if (independent) setSheet({ ...sheet, skills: updateEntry(sheet.skills, { ...independent, entity: next }) })
  }

  function updateSkills(next: Skill[]) {
    if (!conflict) setError('')
    if (!entity) {
      const names = new Map(skills.map(s => [s.id,s.name]))
      const renamed = new Set(next.filter(s => names.has(s.id) && names.get(s.id) !== s.name).map(s => s.id))
      const refreshed = !renamed.size ? next : next.map(skill => {
        if (skill.function !== 'Independent' || !skill.entity) return skill
        const before = skill.entity.flaws
        if (!before.some(f => f.tags.some(t => t.whenTarget?.id && renamed.has(t.whenTarget.id)))) return skill
        const after = linkedFlaws(before, availableSkills(next,skill))
        return before === after ? skill : {...skill, entity:{...skill.entity, flaws:after}}
      })
      setSheet({ ...sheet, skills:refreshed, flaws:linkedFlaws(flaws,next) })
    } else if (next.every((skill): skill is SubordinateSkill => skill.function !== 'Independent')) {
      updateEntity({ ...entity, skills:next, flaws:linkedFlaws(flaws,next) })
    }
  }

  function updateFlaws(next: Flaw[]) {
    if (!conflict) setError('')
    if (entity) updateEntity({ ...entity, flaws: next })
    else setSheet({ ...sheet, flaws: next })
  }

  useLayoutEffect(() => {
    onDirtyChange(dirty)
    if (!dirty) return
    function warn(event: BeforeUnloadEvent) { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => {
      onDirtyChange(false)
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty, onDirtyChange])

  function reportSaveError(failure: unknown, fallback: string) {
    if (failure instanceof CharacterChangedError) {
      setConflict(true)
      setError(libraryEntry ? 'This entry changed in another tab. Reload the saved entry to review the latest changes.' : 'This character changed in another tab. Your edits are still here. Reload the saved sheet to use the latest version.')
    } else if (failure instanceof SheetValidationError) {
      setError(failure.message)
    } else {
      setError(fallback)
    }
  }

  function restoreSaved(saved: Character) {
    const savedSheet = saved.sheet ?? emptySheet()
    setBase(saved)
    setOriginal(savedSheet)
    setSheet(savedSheet)
    setDraftPlay(saved.play)
  }

  async function editIdentity(before: SheetIdentity, next: SheetIdentity) {
    if (!await flushBuildRef.current?.(true)) throw new Error('Finish the highlighted fields first.')
    setSaving(true)
    try {
      if (libraryEntry && independentId) {
        // The library uses a single-entry sheet adapter. Keep any BP/notes just flushed.
        const current = latestBase.current
        const updated = withIdentity(current.sheet!, independentId, next)
        restoreSaved(await onSave(current, next.name, updated))
      } else restoreSaved(await onIdentity(before, next))
    } catch (cause) {
      if (cause instanceof CharacterChangedError) {
        const latest = libraryEntry ? await onReload(base) : await getCharacter(base.id)
        if (latest) restoreSaved(latest)
        else reportSaveError(cause, '')
      }
      throw cause
    } finally { setSaving(false) }
  }

  function validate(leaving: boolean) {
    if (!isCharacterSheet(sheet)) {
      const invalidSkill = skills.find(skill => !isCharacterSheet({ ...emptySheet(), skills: [skill] }))
      const invalidFlaw = flaws.find(flaw => !isCharacterSheet({ ...emptySheet(), flaws: [flaw] }))
      const entry = invalidSkill ?? invalidFlaw
      if (!leaving) return false
      if (entry) {
        setLedger(invalidSkill ? 'skills' : 'flaws')
        setSearch('')
        setFunctionFilter('')
        newEntry.current = (invalidSkill ? 'build-skill-' : 'build-flaw-') + entry.id
        invalidEntry.current = true
      }
      setError(entry ? 'Complete the required fields for ' + (entry.name.trim() || (invalidSkill ? 'the unnamed Skill' : 'the unnamed Flaw')) + '.' : 'Check the sheet fields before saving.')
      return false
    }

    const originalIndependent = original.skills.find(skill => skill.id === independentId && skill.function === 'Independent')
    const previousBuild = originalIndependent?.function === 'Independent' ? originalIndependent.entity : original
    const duplicate = newDuplicateTag(skills, previousBuild?.skills ?? []) ?? newDuplicateTag(flaws, previousBuild?.flaws ?? [], bindingSkills)
    if (duplicate) {
      setError(duplicate)
      return false
    }
    return !leaving || formRef.current?.reportValidity() !== false
  }

  // Write one snapshot at a time. Never replace fields edited while IndexedDB was busy.
  async function write() {
    try {
      const saved = await onSave(base, base.name, sheet, draftPlay)
      flushSync(() => {
        setBase(saved)
        setOriginal(sheet)
        setDraftPlay(current => current === draftPlay ? saved.play : current)
        setError('')
      })
      return true
    } catch (failure) {
      reportSaveError(failure, 'Could not save the sheet on this device. Try again.')
      return false
    }
  }

  useLayoutEffect(() => {
    latestBase.current = base
    flushBuildRef.current = async (leaving = false) => {
      if (inFlight.current) {
        if (!await inFlight.current) return false
        return flushBuildRef.current?.(leaving) ?? false
      }
      if (saving || conflict) return false
      if (dirty && focusedKind) {
        if (leaving) setError('Save or cancel the editor changes before leaving.')
        return false
      }
      if (!dirty) return !leaving || formRef.current?.reportValidity() !== false
      if (!validate(leaving)) return false
      inFlight.current = write().finally(() => { inFlight.current = null })
      if (!await inFlight.current) return false
      // A navigation may have arrived while the user was still typing.
      return leaving ? flushBuildRef.current?.(true) ?? false : true
    }
    return () => { flushBuildRef.current = null }
  })

  useEffect(() => {
    if (entryId || !dirty || conflict || saving) return
    const save = () => { void flushBuildRef.current?.() }
    const timer = window.setTimeout(save, typing.current ? 300 : 0)
    const onVisibility = () => { if (document.hidden) save() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [entryId, dirty, sheet, draftPlay, conflict, saving, flushBuildRef])

  async function reloadSaved() {
    if (dirty && !await confirmAction('Reload Saved Sheet', 'Replace your unsaved edits with the latest saved sheet?')) return
    setSaving(true)
    try {
      const saved = await onReload(base)
      if (saved) {
        restoreSaved(saved)
        setConflict(false)
        setError('')
        setReloadCount(count => count + 1)
      }
    } catch {
      setError('Could not reopen the saved sheet. Your edits are still here.')
    } finally {
      setSaving(false)
    }
  }

  const playDraft = draftPlay ?? emptyPlay()
  // Cleanup and Rest must preview the same revision that confirmation will change.
  async function beforeReview() {
    return await flushBuildRef.current?.(true) ? latestBase.current : undefined
  }
  async function finish(apply: SessionChange) {
    if (saving || !await flushBuildRef.current?.(true)) throw new Error('Finish the highlighted fields first.')
    setSaving(true)
    try {
      restoreSaved(await onFinish(latestBase.current, apply))
    } catch (failure) {
      reportSaveError(failure, 'Could not finish the session.')
      throw failure
    } finally { setSaving(false) }
  }
  const enemy = isEnemy(sheet.sheetType)
  const marks = pendingImprovements(sheet, playDraft).filter(mark =>
    !independent ||
    mark.owner === independent.id ||
    (!mark.owner && mark.skillId === independent.id)
  )
  const matches = (value:Skill|Flaw) => [value.name,value.description,...value.tags.map(tagDisplayName),
    'function' in value?value.function:value.bane && tagDisplayName(value.bane)].join(' ').toLowerCase().includes(search.trim().toLowerCase())
  const visibleSkills = skills.filter(skill => names.editingId === skill.id || (matches(skill) && (!functionFilter || skill.function === functionFilter)))
  const visibleFlaws = flaws.filter(flaw => names.editingId === flaw.id || matches(flaw))
  const listLength = ledger === 'skills' ? skills.length : flaws.length
  const displayLength = ledger === 'skills' ? visibleSkills.length : visibleFlaws.length
  const focusedEntry=skills.find(skill=>skill.id===entryId)??flaws.find(flaw=>flaw.id===entryId)
  const standalone=libraryEntry && !entity
  function exitEditor(){
    if(routeId)onNavigate(doneHref)
    else {
      setLocalId(undefined)
      requestAnimationFrame(()=>{
        const row = document.getElementById('build-'+(focusedKind==='skills'?'skill':'flaw')+'-'+entryId)
        focusVisible(row?.querySelector<HTMLElement>('.ledger-summary') ?? document.querySelector<HTMLElement>('[data-add-entry]'))
      })
    }
  }
  function cancelEditor(){
    if(saving||inFlight.current)return
    invalidEntry.current=false
    flushSync(()=>{setSheet(original);setDraftPlay(base.play);setError('');setConflict(false);setReloadCount(n=>n+1)})
    exitEditor()
  }
  async function saveEditor(after=exitEditor){
    if(saving||conflict||inFlight.current)return
    if(!validate(true))return
    setSaving(true)
    try {
      if(!dirty||await write()){
        flushSync(()=>setSaving(false))
        after()
      }
    } finally {setSaving(false)}
  }
  async function editRow(id:string){
    if(await flushBuildRef.current?.(true))setLocalId(id)
  }
  const ledgerSwitch = <div className="ledger-switch" role="group" aria-label="Build entries">{(['skills', 'flaws'] as const).map(kind => {
    const label = kind === 'skills' ? 'Skills' : 'Flaws'
    const count = kind === 'skills' ? skills.length : flaws.length
    return <button type="button" key={kind} aria-pressed={ledger === kind} aria-label={`${label} · ${count}`}
      onClick={() => { setLedger(kind); setSearch('') }}>{label}<small className="tab-count">{count}</small></button>
  })}</div>
  const searchList = <div className="build-ledger-tools">
    {ledger === 'skills' && skills.length > 1 && <label>Skill Function<select value={functionFilter} onChange={event => setFunctionFilter(event.target.value)}>
      <option value="">All functions</option>{functions.map(kind => <option key={kind}>{kind}</option>)}</select></label>}
    {(listLength > 1 || search) && <label>Search {ledger === 'skills' ? 'Skills' : 'Flaws'}<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>}
    {!!listLength && !displayLength && <p role="status">No matching {ledger}. <button type="button" className="secondary-button" onClick={() => { setSearch(''); setFunctionFilter('') }}>Clear filters</button></p>}</div>
  async function addEntry(kind: 'skills' | 'flaws', listKey?: string) {
    if (!await flushBuildRef.current?.(true)) return
    setSearch('')
    setFunctionFilter('')
    const id = crypto.randomUUID()
    setLocalId(id)
    const entry = { id, ...(listKey && { layoutList: listKey }), name: '', description: '', tags: [] }
    if (kind === 'skills') {
      newEntry.current = 'build-skill-' + id
      updateSkills([...skills, { ...entry, function: 'Action', total: null, buildPoints: null }])
    } else {
      newEntry.current = 'build-flaw-' + id
      updateFlaws([...flaws, { ...entry, flawPoints: null, magnitude: null, bane: null }])
    }
  }
  function focusAfterRemoval(rows: { id: string }[], id: string, kind: 'skill' | 'flaw', headingId: string) {
    const index = rows.findIndex(entry => entry.id === id)
    const next = rows[index + 1] ?? rows[index - 1]
    requestAnimationFrame(() => {
      const header = next && document.getElementById(`build-${kind}-${next.id}`)?.querySelector<HTMLElement>('.ledger-summary')
      focusVisible(header || document.getElementById(headingId)?.closest('section')?.querySelector<HTMLElement>('[data-add-entry]'))
    })
  }
  function ledgerHead(title: string, headingId: string, kind: 'skills' | 'flaws', listKey?: string) {
    if (focusedKind) return <h3 id={headingId} className="visually-hidden">{title}</h3>
    return <><header className="ledger-head"><h2 className="visually-hidden" id={headingId}>{title}</h2>{ledgerSwitch}
      <div className="exchange-tools">
        <ImportEntries key={kind} existing={[...bindingSkills,...flaws]}
          owner={independent?.name ?? base.name} subordinate={!!entity} onImport={copy => {
            if (conflict || saving) throw new Error('Finish saving this sheet before importing.')
            const entries = [...copy.skills,...copy.flaws]
            for (const entry of entries) {
              const entity = 'function' in entry && entry.function === 'Independent' ? entry.entity : undefined
              const duplicate = newDuplicateTag([entry, ...entity?.skills ?? [], ...entity?.flaws ?? []], [], [...bindingSkills, ...copy.skills])
              if (duplicate) throw new Error(duplicate)
            }
            for (const entry of copy[kind]) if (listKey) entry.layoutList = listKey
            setSearch('')
            setFunctionFilter('')
            const target = copy[kind].length ? kind : copy.skills.length ? 'skills' : 'flaws'
            setLedger(target)
            newEntry.current = (target === 'skills' ? 'build-skill-' : 'build-flaw-') + copy[target][0].id
            const nextSkills = [...skills,...copy.skills]
            const nextFlaws = [...flaws,...copy.flaws]
            if (!entity) setSheet({...sheet,skills:nextSkills,flaws:nextFlaws})
            else if (nextSkills.every((skill):skill is SubordinateSkill=>skill.function!=='Independent'))
              updateEntity({...entity,skills:nextSkills,flaws:nextFlaws})
          }} />
      <button type="button" className="secondary-button icon-button" data-add-entry={kind} onClick={() => addEntry(kind, listKey)}>
        <SheetIcon name="Plus" />{kind === 'skills' ? 'Add Skill' : 'Add Flaw'}</button></div></header>
      <div id="build-entries" tabIndex={-1}>{searchList}</div></>
  }
  const lists: SheetListRenderers = {
    skills: ({ title, headingId, listKey, fields, entryFields, contains, nativeFields, arranged, summaryFields }) => <section className="panel sheet-fields" aria-labelledby={headingId}>
      {ledgerHead(title, headingId, 'skills', listKey)}
      {fields}
      {names.sort((focusedKind ? skills.filter(entry => entry.id === entryId) : visibleSkills).filter(contains)).map((skill) => (
        <div key={skill.id} className="build-entry">
          {!focusedKind && !enemy && !libraryEntry && <ImprovementMark skill={skill} state={state} edit={change => updateSettings(change(state))}
            blocked={skill.tags.some(t => findLinkedTag(coreReference, t)?.id.endsWith('.no-improvement'))} />}
        <SkillFields standalone={libraryEntry && !entity} skill={skill} sheet={sheet} focused={Boolean(focusedKind)} editRow={editRow} functions={functions} subordinate={Boolean(entity)} draftEvents={names.events(skill)}
          editIndependent={id => void saveEditor(()=>onNavigate(libraryEntry ? path + '/independent' : path + '/independent/' + id + '/build'))}
          hasPlayState={skill.function === 'Independent' && (base.play?.independent.some(({ id }) => id === skill.id) ?? false)}
          onChange={(value) => updateSkills(updateEntry(skills, value))}
          onRemove={async () => {
            const attached = attachments(coreReference, skills, skill)
            const detail = skill.function === 'Independent' ? ' Its subordinate build and play data will also be removed.' : ''
            const also = attached.length ? ' Also removes ' + attached.map(s => s.name).join(', ') + '.' : ''
            if (!await confirmAction('Remove Skill', `Remove ${skill.name.trim() || 'this unnamed Skill'} from the sheet?${detail}${also}`)) return
            focusAfterRemoval(names.sort(visibleSkills.filter(contains)), skill.id, 'skill', headingId)
            updateSkills(skills.filter(s => s !== skill && !attached.includes(s)))
          }}
          entryFields={entryFields(skill.id)} summary={summaryFields?.(skill.id)} nativeFields={nativeFields} arranged={arranged}
        /></div>
      ))}
    </section>,
    flaws: ({ title, headingId, listKey, fields, entryFields, contains, nativeFields, summaryFields }) => <section className="panel sheet-fields" aria-labelledby={headingId}>
      {ledgerHead(title, headingId, 'flaws', listKey)}
      {fields}
      {names.sort((focusedKind ? flaws.filter(entry => entry.id === entryId) : visibleFlaws).filter(contains)).map((flaw) => (
        <FlawFields subordinate={!!entity} standalone={libraryEntry && !entity} key={flaw.id} flaw={flaw} sheet={sheet} focused={Boolean(focusedKind)} editRow={editRow} draftEvents={names.events(flaw)}
          onChange={(value) => updateFlaws(updateEntry(flaws, value))}
          onRemove={() => {
            focusAfterRemoval(names.sort(visibleFlaws.filter(contains)), flaw.id, 'flaw', headingId)
            updateFlaws(flaws.filter(({ id }) => id !== flaw.id))
          }}
          entryFields={entryFields(flaw.id)} summary={summaryFields?.(flaw.id)} nativeFields={nativeFields}
        />
      ))}
    </section>,
  }

  const editor = (
    <TagLibrariesContext.Provider value={{ bindings, focusNewTag: id => { newEntry.current = 'build-tag-' + id } }}>
    <form ref={formRef} className="sheet-form" data-focused-entry={focusedKind || undefined} aria-busy={saving} data-save-pending={dirty || undefined}
      onChangeCapture={event => {
        const field = event.target
        typing.current = field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.type === 'text')
        if (!conflict) setError('')
      }}
      onBlurCapture={() => {
        if (!entryId && typing.current) void flushBuildRef.current?.()
        typing.current = false
      }}
      onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if(focusedKind)void saveEditor();else void flushBuildRef.current?.(true) }} onInvalid={(event) => {
      let details = (event.target as HTMLElement).closest('details')
      while (details) {
        details.open = true
        details = details.parentElement?.closest('details') ?? null
      }
    }}>
      <fieldset disabled={saving} className="sheet-edit" aria-label="Build">
        <SheetLayoutView sections={libraryEntry ? (focusedKind ? [focusedKind] : ['character:profile', 'art', 'universal', ledger]) : focusedKind ? [focusedKind] :
          ['character:profile', 'enemy', 'art', 'universal', ledger, 'cleanup', 'settings']} lists={lists} standard={{
        cleanup: !enemy && (!independent || marks.length > 0) && <><section className="panel sheet-fields" aria-labelledby="build-session">
          <header className="ledger-head"><h2 id="build-session">Improvements</h2>
            {!independent && <CleanupButton action="session" beforeReview={beforeReview} play={playDraft} sheet={sheet} revision={base.revision} onApply={finish} />}
          </header>
          {marks.length ? marks.map(mark => <p key={mark.key}>{mark.label} · Pending</p>) : <p className="sheet-note">No pending marks.</p>}
        </section>
          {!independent && !focusedKind && <Downtime beforeReview={beforeReview} sheet={original} onChange={async (change, revision) => {
              if (revision !== base.revision) throw new Error('This sheet changed. Review downtime again.')
              await finish((sheet, play) => ({sheet, play:change(play)}))
            }} />}
        </>,
        enemy: (nativeFields) => !independent && enemy && <EnemyBuild sheet={sheet} settings={nativeFields}
          onChange={(enemyProfile) => setSheet({ ...sheet, enemyProfile })} />,
        'character:profile': (nativeFields) => entity && investments ? (
          <section className="panel sheet-fields" aria-labelledby="independent-profile-title">
            <header className="ledger-head profile-heading">
              <h2 id="independent-profile-title">Build Profile</h2>
              {(independentEditor || libraryEntry) && <button type="button" className="secondary-button"
                onClick={() => onNavigate(independentEditor ?? doneHref)}>Edit Independent</button>}
            </header>
            <div className="budget-pools independent-pools">
              <div><small>Subordinate Skills</small><strong>{investments.skillBP} <small>BP invested</small></strong></div>
              <div><small>Flaw Points</small><strong>{investments.flawPoints} <small>FP invested</small></strong></div>
              <div><PointField label="Creation Flaw BP" value={entity.flawAllowance}
                onChange={(flawAllowance) => updateEntity({ ...entity, flawAllowance })} /></div>
            </div>
          </section>
        ) : !enemy && <CharacterBuildProfile sheet={sheet} settings={nativeFields}
          onComplete={complete => setSheet(current => {
            const next = { ...current }
            if (complete) next.creationComplete = true
            else delete next.creationComplete
            return next
          })}
          onChange={(creationPackage) => setSheet((current) => {
            const next = { ...current }
            if (creationPackage) next.creationPackage = creationPackage
            else delete next.creationPackage
            return next
          })} />,
        art: <BuildDescription value={independent?.description ?? sheet.description}
          onChange={description => setSheet(independent
            ? {...sheet, skills:updateEntry(sheet.skills, {...independent, description})}
            : {...sheet, description})} />,
        universal: (nativeFields) => (
          <section className="panel sheet-fields" aria-labelledby="universal-edit">
            <h2 id="universal-edit">Universal Skills</h2>
            {independent ? universalRow('health','Health') : <NativeFields section="universal" mode="build" settings={nativeFields} views={{
              health: label => universalRow('health',label ?? 'Health'),
              stamina: label => universalRow('stamina',label ?? 'Stamina'),
            }} defaults={(draw) => <div className="universal-build-fields">
              {draw('health')}{draw('stamina')}
            </div>} />}
          </section>
        ),
        settings: (nativeFields) => !independent && <section className="panel sheet-fields" aria-labelledby="settings-title">
          <h2 id="settings-title" tabIndex={-1}>Settings</h2>
          <NativeFields section="settings" mode="build" settings={nativeFields} views={{
            type: (label) => <label>{label ?? 'Sheet Type'}
            <select value={sheetTypeOptionKey(sheet.sheetType)} onChange={(event) => {
              if (!sheetTypes.has(event.target.value)) return
              const next = { ...sheet }
              const sheetType = sheetTypes.get(event.target.value)
              if (sheetType) next.sheetType = sheetType
              else delete next.sheetType
              if (isEnemy(sheetType) && !next.enemyProfile) {
                next.enemyProfile = { tier: 'Basic', threat: 'Foe' }
              }
              setSheet(next)
            }}>
              {[...sheetTypes].map(([key, type]) => <option key={key} value={key}>
                {sheetTypeName(type)}
              </option>)}
            </select>
          </label>,
          }} defaults={(draw) => draw('type')} />
          <fieldset className="sheet-fields foundry-token-settings">
            <legend>Foundry Token Settings</legend>
            <Check label="Link Actor Data" caption="Link Actor Data" checked={token.actorLink}
              onChange={actorLink => setSheet({ ...sheet, foundryToken: { ...token, actorLink } })} />
            <Check label="Append Incrementing Number" caption="Append Incrementing Number" checked={token.appendNumber}
              onChange={appendNumber => setSheet({ ...sheet, foundryToken: { ...token, appendNumber } })} />
            <p>Foundry numbers unlinked tokens when they’re placed.</p>
          </fieldset>
        </section>,
        }} />
      </fieldset>
      {(libraryEntry || focusedKind || error) && <div className="backup-actions build-savebar">
        {error && <p role="alert" className="notice">{error}</p>}
        {conflict && <button type="button" className="secondary-button" onClick={reloadSaved}>{libraryEntry ? 'Reload Saved Entry' : 'Reload Saved Sheet'}</button>}
        {error && !conflict && <button type="button" className="secondary-button" onClick={() => focusedEntry ? void saveEditor() : void flushBuildRef.current?.(true)}>Retry</button>}
        {focusedEntry ? <>
          {!standalone && <ActionButton icon="Trash" className="remove-focused" disabled={saving||conflict}
            label={focusedKind==='skills'?'Remove Skill':'Remove Flaw'}
            onClick={async()=>{
              const skill='function' in focusedEntry
              const attached=skill?attachments(coreReference,skills,focusedEntry):[]
              if(!await confirmAction(skill?'Remove Skill':'Remove Flaw','Remove '+(focusedEntry.name||'this entry')+' from this sheet?'+
                (attached.length?' Attached Skills will also be removed.':'')+
                (skill&&focusedEntry.function==='Independent'?' Its subordinate build and play data will also be removed.':'')))return
              flushSync(()=>{
                if(skill)updateSkills(skills.filter(s=>s!==focusedEntry&&!attached.includes(s)))
                else updateFlaws(flaws.filter(f=>f!==focusedEntry))
                setLocalId(undefined)
              })
              if(routeId)onNavigate(doneHref)
            }} />}
          <button type="button" disabled={saving} className="secondary-button" onClick={cancelEditor}>Cancel</button>
          <button type="submit" disabled={saving||conflict} className="primary-button">Save</button>
        </> : libraryEntry && <button type="button" className="secondary-button" onClick={()=>onNavigate(doneHref)}>Done</button>}
      </div>}
    </form>
    </TagLibrariesContext.Provider>
  )
  const dialog=focusedEntry && <SheetDialog wide busy={saving} title={focusedEntry.name || (focusedKind==='skills'?'New Skill':'New Flaw')}
    caption={(focusedKind==='skills'?'Skill':'Flaw')+' Editor · '+(independent?.name??base.name)} onClose={cancelEditor}
    tools={<>{!standalone && <SaveEntry entry={focusedEntry} skills={skills}/>}<ExportEntry entry={focusedEntry} skills={skills}/></>}>
    {editor}
    {standalone && entryActions}
  </SheetDialog>
  const libraryBuild = libraryEntry && independent && !dialog && <>
    <header className="sheet-identity">
      <IdentityEditor kind="Independent Skill" busy={saving || conflict} update={editIdentity}
        value={{name: independent.name, description: independent.description, art: entity?.art}} />
    </header>
    {editor}
  </>
  const content = libraryEntry || !path ? libraryBuild || dialog || editor : <div inert={saving}><PlaySheet character={{ ...base, sheet, play: draftPlay }} independent={independent} path={path} screen="build"
    heading={focusedKind === 'skills' ? 'Skill Editor' : focusedKind === 'flaws' ? 'Flaw Editor' : undefined}
    onIdentity={editIdentity} enemyAction={enemyAction} onEndScene={finish} beforeReview={beforeReview}
    onChange={async change => { setDraftPlay(current => applyPlayChange(current ?? emptyPlay(), sheet, change)) }}>{dialog || editor}</PlaySheet></div>
  return <NumberDraftReset.Provider value={reloadCount}>{content}</NumberDraftReset.Provider>
}
