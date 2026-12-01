import { SheetIcon } from './SheetIcon'
import { confirmAction } from './confirm-action'
import { sameReferenceData } from '@mutts/core/library/content-pack'
import { pendingImprovements } from '../library/session-improvement'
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
import { sheetFlawMagnitude, sheetUniversalTotal, skillBase, universalTotal } from '@mutts/core/library/skill-totals'
import { automaticCounters, hasAutonomousTag } from '@mutts/core/library/skill-trackers'
import { BuildCounters, CharacterArt } from './BuildOptions'
import { PlayNumber, stepValue } from './PlayNumber'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { normalizeCharacterName } from '@mutts/core/domain/character'
import type { Character } from '@mutts/core/domain/character'
import { categoryOrder, emptyIndependentBuild, emptySheet, skillFunctions, tagCategories } from '@mutts/core/domain/sheet'
import type { CharacterSheet, Flaw, IndependentBuild, IndependentSkill, ManualTag, Skill, SkillFunction, SubordinateSkill, TagCategory } from '@mutts/core/domain/sheet'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { skillCost, flawCost, editableTagCost, usesNestedCost } from '@mutts/core/library/build-cost'
import { flawWarnings, skillWarnings } from '@mutts/core/library/build-warnings'
import { coreReference } from '../library/core'
import { findLinkedTag } from '@mutts/core/library/reference'
import { BuildCostPreview } from './BuildCostPreview'
import { BuildWarnings } from './BuildWarnings'
import { CatalogTagPicker } from './CatalogTagPicker'
import { TagLibrariesContext } from './TagLibraries'
import { TagParameterInput } from './TagParameterInput'
import { NestedCostBinding, withNestedBinding } from './NestedCostBinding'
import { buildBindingNames, manualBindingNames } from './binding-suggestions'
import { SuggestInput, textSuggestions } from './SuggestInput'
import { useDraftNameOrder, useDraftOrder } from './alphabetical'
import { displayedTotal, flawLabel, orderedTags, skillLabel } from './sheet-display'
import { SheetValidationError, CharacterChangedError } from '../storage/characters'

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

function withArt<T extends { art?: string }>(entry: T, art?: string): T {
  const next = { ...entry }
  if (art) next.art = art
  else delete next.art
  return next
}

function PointField({ label, value, onChange }: { label: string; value: number | null; onChange: Change<number | null> }) {
  return <PlayNumber onClear={() => onChange(null)} label={label} value={value} onChange={onChange}
    onStep={(delta) => onChange(stepValue(value ?? 0, delta))} />
}

function TagFields({ tag, categories, onChange, onRemove, draftEvents }: {
  tag: ManualTag
  categories?: readonly TagCategory[]
  onChange: Change<ManualTag>
  onRemove: () => void
  draftEvents?: DraftEvents
}) {
  const { reference } = tag
  const { bindings } = useContext(TagLibrariesContext)
  const definition = findLinkedTag(coreReference, tag)
  const parameters = definition?.parameters ?? []
  const cost = editableTagCost(coreReference, tag)
  const creditCaption = definition?.contexts.includes('Reward') ? 'GM approved this Tag' : 'Approved Cost'
  const confirmCredit = definition && (definition.category === 'Restriction' || definition.contexts.includes('Reward') ||
    definition.id === 'range.self-only')
  // A backup can omit a binding. Show an empty field until the player enters a value.
  const variables = [...tag.variables, ...parameters
    .filter((parameter) => !tag.variables.some(({ name }) => name === parameter.name))
    .map(({ name }) => ({ name, value: '' }))]

  function changeVariable(index: number, variable: ManualTag['variables'][number]) {
    const next = [...tag.variables]
    if (index < next.length) next[index] = variable
    else next.push(variable)
    onChange({ ...tag, variables: next })
  }

  return (
    <details id={'build-tag-' + tag.id} className="sheet-item tag-editor" {...draftEvents}>
      <summary>{tagDisplayName(tag) || 'New Tag'}</summary>
      <fieldset className="tag-fields sheet-fields">
        <legend>{tag.category === 'Bane' && !categories ? 'Bane Tag' : 'Tag'}</legend>
        {reference ? <div className="linked-facts">
          <span className="tag-origin"><SheetIcon name="Library" />Library · {tag.category ?? 'Tag'}</span>
          <span>Cost <output aria-label="Cost">{cost ?? reference.snapshot.printedCost}</output></span>
        </div> : <>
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
              </div>
              {!reference && <button type="button" className="secondary-button" onClick={() =>
                onChange({ ...tag, variables: tag.variables.filter((_, i) => i !== index) })
              }>Remove Variable</button>}
            </fieldset>
          )
        })}
        {confirmCredit && cost !== null && <Check label={creditCaption} caption={creditCaption} checked={tag.creditConfirmed ?? false}
          onChange={(creditConfirmed) => onChange({ ...tag, creditConfirmed })} />}
        {reference && (
          <details className="linked-tag">
            <summary>Linked Tag</summary>
            <div className="sheet-fields">
              <p className="sheet-note">{reference.packId} {reference.contentVersion}</p>
              <p>{reference.snapshot.description}</p>
              <p className="sheet-note">Reference cost · {reference.snapshot.printedCost}</p>
              <p className="sheet-note">{reference.snapshot.section}</p>
            </div>
          </details>
        )}
        <div className="backup-actions">
          {reference ? (
            <button type="button" className="secondary-button" onClick={async () => {
              if (!await confirmAction('Unlink Tag', 'Make this a custom Tag on this sheet? Its label, category, cost, and variables will be kept.')) return
              const { id, label, category, variables } = tag
              onChange({ id, label, category, variables: tag.nestedTag
                ? [...variables.filter(({ name }) => name !== 'X'), { name: 'X', value: tagDisplayName(tag.nestedTag) }]
                : variables, cost })
            }}>Unlink Tag</button>
          ) : (
            <button type="button" className="secondary-button" onClick={() =>
              onChange({ ...tag, variables: [...tag.variables, { name: '', value: '' }] })
            }>Add Variable</button>
          )}
          <button type="button" className="secondary-button" onClick={onRemove}>Remove Tag</button>
        </div>
      </fieldset>
    </details>
  )
}

function BuildEntryHeading({ name, kind, points, tags }: {
  name: string; kind: string; points: number | null; tags: number
}) {
  return <><span className="ledger-name"><b>{name || (kind === 'Flaw' ? 'New Flaw' : 'New Skill')}</b>
    <small>{kind}{tags > 0 && ` · ${tags} ${tags === 1 ? 'Tag' : 'Tags'}`}</small></span>
    <span className="entry-stat">{points ?? '—'}<small>{kind === 'Flaw' ? 'FP' : 'BP'}</small></span></>
}

function TagList({ tags, categories, functionTag, flaw = false, onChange }: {
  tags: ManualTag[]
  categories: readonly TagCategory[]
  functionTag?: SkillFunction
  flaw?: boolean
  onChange: Change<ManualTag[]>
}) {
  const drafts = useDraftOrder<ManualTag>()
  return (
    <section className="editor-section">
      <header className="editor-section-head"><h4>{flaw ? 'Flaw Tags' : 'Tags'} <small>{tags.length}</small></h4></header>
      <CatalogTagPicker categories={categories} functionTag={functionTag}
        buttonLabel={flaw ? 'Add Flaw Tag' : undefined} customButtonLabel={flaw ? 'Add Custom Flaw Tag' : undefined}
        onCopy={(tag) => onChange([...tags, tag])} onAddCustom={() => { const tag = newTag(); onChange([...tags, tag]); return tag.id }}
      />
      {orderedTags(tags, functionTag ? categoryOrder[functionTag] : categories, drafts.sortKey).map((tag) => (
        <TagFields key={tag.id} tag={tag} categories={categories} draftEvents={drafts.events(tag)}
          onChange={(value) => onChange(updateEntry(tags, value))}
          onRemove={() => onChange(tags.filter(({ id }) => id !== tag.id))}
        />
      ))}
    </section>
  )
}

function confirmRemoveIndependentBuild(skill: Skill, hasPlayState: boolean) {
  const entity = skill.function === 'Independent' ? skill.entity : undefined
  if (hasPlayState) return confirmAction('Remove Subordinate Build', `Remove ${skill.name}’s subordinate build and play data? Saving applies this removal.`)
  if (!entity || (!entity.skills.length && !entity.flaws.length && entity.flawAllowance === null &&
    !entity.art && entity.autonomousOverride === undefined && !entity.showStaticAddButtons)) return true
  return confirmAction('Remove Subordinate Build', `Remove the subordinate build for ${skill.name}? Saving will remove its Skills, Flaws, art, and settings from the character.`)
}

function SkillFields({ skill, sheet, focused, functions, subordinate, hasPlayState, editIndependent, dirty, onChange, onRemove, state, onSettingsChange, draftEvents, entryFields, nativeFields, arranged, summary }: {
  skill: Skill
  focused: boolean
  functions: readonly SkillFunction[]
  subordinate: boolean
  hasPlayState: boolean
  editIndependent: (id: string) => void
  dirty: boolean
  onChange: Change<Skill>
  onRemove: () => void
  state: EntityPlay
  onSettingsChange: Change<EntityPlay>
  draftEvents: DraftEvents
  sheet: CharacterSheet
  entryFields?: ReactNode
  nativeFields?: NativeFieldSetting[]
  arranged?: boolean
  summary?: SummaryFields
}) {
  const Container = focused ? 'section' : 'details'
  const Heading = focused ? 'header' : 'summary'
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
      {label ?? (skill.function === 'Independent' ? 'Health Skill Total' : 'Skill Total')} <strong>{values.total ?? '—'}</strong>
    </p>,
    magnitude: (label) => skill.function === 'Passive' && <p>{label ?? 'Static Magnitude'} <strong>{values.magnitude ?? '—'}</strong></p>,
    remainder: (label) => skill.function === 'Passive' && <p>{label ?? 'Remainder BP'} <strong>{values.remainder ?? '—'}</strong></p>,
    description: (label) => <label>{label ?? 'Description'}
      <textarea value={skill.description} onChange={(event) => onChange({ ...skill, description: event.target.value })} />
    </label>,
    tags: (label) => <>
      {label && <h3>{label}</h3>}
      <TagList tags={skill.tags} categories={categories} functionTag={skill.function} onChange={(tags) => {
        const next = { ...skill, tags }
        delete next.gmApprovedNegativeCost
        onChange(next)
      }} />
    </>,
    counters: (label) => <>
      {label && <h3>{label}</h3>}
      {counters.map(({ id, name, resetTo, scope }) => <p className="sheet-note" key={id}>{name} counter · Maximum {resetTo} · {scope}</p>)}
      <BuildCounters state={state} skill={skill} onChange={onSettingsChange} />
    </>,
  }
  const costNote = !cost.result && (values.total !== null || values.magnitude !== null) &&
    <p className="sheet-note">Showing the previously saved value while costs are unresolved.</p>
  const review = <>
    <BuildWarnings warnings={skillWarnings(coreReference, skill, subordinate)} />
    <BuildCostPreview cost={cost} tags={tags} />
    {(cost.approvalNeeded || skill.gmApprovedNegativeCost) &&
      <Check label="GM approved the negative Tag total" caption="GM approved the negative Tag total"
        checked={skill.gmApprovedNegativeCost ?? false} onChange={(gmApprovedNegativeCost) => onChange({ ...skill, gmApprovedNegativeCost })} />}
  </>
  views['tags-divider'] = views['review-divider'] = views['counters-divider'] = views['remove-divider'] =
    () => <hr className="sheet-divider" />
  views.review = () => review
  return (
    <Container id={"build-skill-" + skill.id} className="sheet-item ledger-entry" {...draftEvents}>
      <Heading className="ledger-summary" tabIndex={focused ? -1 : undefined} aria-label={skillLabel(skill, tags, displayedTotal(values.total), values.magnitude, summary)}>
        <BuildEntryHeading name={skill.name} kind={skill.function} points={skill.buildPoints} tags={tags.length} />
      </Heading>
      <div className="sheet-fields">
        <NativeFields section="skills" entryId={skill.id} mode="build" settings={nativeFields} views={views} defaults={(draw) => <>
          <div className="editor-identity">{draw('name')}{draw('function')}</div>
          <div className="editor-points">{draw('bp')}<div className="editor-result">{draw('total')}{draw('magnitude')}{draw('remainder')}</div></div>
          {costNote}{draw('description')}{draw('tags')}{draw('review')}
          <section className="editor-section"><h4>Counters</h4>{draw('counters')}</section>
        </>} />
        {(arranged || !!nativeFields?.length) && costNote}
        {entryFields}
        {skill.function === 'Independent' && <button type="button" className="secondary-button" onClick={() => editIndependent(skill.id)}>{dirty ? 'Save & edit Independent' : 'Edit Independent'}</button>}
        <button type="button" className="text-button remove-entry" onClick={async () => {
          if (await confirmRemoveIndependentBuild(skill, hasPlayState)) onRemove()
        }}>Remove Skill</button>
      </div>
    </Container>
  )
}

function FlawFields({ flaw, sheet, focused, onChange, onRemove, draftEvents, entryFields, nativeFields, summary }: {
  focused: boolean; flaw: Flaw; sheet: CharacterSheet; onChange: Change<Flaw>; onRemove: () => void; draftEvents: DraftEvents; entryFields?: ReactNode; nativeFields?: NativeFieldSetting[]; summary?: SummaryFields
}) {
  const Container = focused ? 'section' : 'details'
  const Heading = focused ? 'header' : 'summary'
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
        <TagList tags={flaw.tags} categories={['Flaw']} flaw onChange={(tags) => onChange({ ...flaw, tags })} />
        {flaw.bane ? (
          <div className="editor-section"><h4>Bane Tag</h4><TagFields tag={flaw.bane}
            onChange={(bane) => onChange({ ...flaw, bane })}
            onRemove={() => onChange({ ...flaw, bane: null })}
          /></div>
        ) : (
          <div className="editor-section" role="region" aria-label="Bane Tag"><h4>Bane Tag</h4>
            <CatalogTagPicker categories={['Bane']} buttonLabel="Add Bane Tag" customButtonLabel="Add Custom Bane Tag"
              onCopy={(bane) => onChange({ ...flaw, bane })} onAddCustom={() => { const bane = newTag('Bane'); onChange({ ...flaw, bane }); return bane.id }}
            />
          </div>
        )}
    </>,
  }
  views['tags-divider'] = views['review-divider'] = views['remove-divider'] = () => <hr className="sheet-divider" />
  views.review = () => <>
    <BuildWarnings warnings={flawWarnings(coreReference, flaw)} />
    <BuildCostPreview cost={cost} tags={flaw.bane ? [...tags, flaw.bane] : tags} />
  </>
  return (
    <Container id={"build-flaw-" + flaw.id} className="sheet-item ledger-entry flaw-editor" {...draftEvents}>
      <Heading className="ledger-summary" tabIndex={focused ? -1 : undefined} aria-label={flawLabel(flaw, tags, magnitude, summary)}>
        <BuildEntryHeading name={flaw.name} kind="Flaw" points={flaw.flawPoints} tags={tags.length + Number(Boolean(flaw.bane))} />
      </Heading>
      <div className="sheet-fields">
        <NativeFields section="flaws" entryId={flaw.id} mode="build" settings={nativeFields} views={views} defaults={(draw) => <>
          {draw('name')}
          <div className="editor-points">{draw('points')}<div className="editor-result">{draw('magnitude')}</div></div>
          {draw('description')}{draw('tags')}{draw('review')}
        </>} />
        {entryFields}
        <button type="button" className="text-button remove-entry" onClick={onRemove}>Remove Flaw</button>
      </div>
    </Container>
  )
}

export function BuildSheet({ character, independentId, path, entryId, onFinish, onSave, onCancel, onDirtyChange }: {
  character: Character
  independentId?: string
  path?: string
  entryId?: string
  onFinish: (base: Character, change: SessionChange) => Promise<Character>
  onSave: (base: Character, name: string, sheet: CharacterSheet, play?: PlayState, destination?: string) => Promise<void>
  onCancel: (reload: boolean, destination?: string) => Promise<void>
  onDirtyChange: Change<boolean>
}) {
  const [base, setBase] = useState(character)
  const [name, setName] = useState(character.name)
  const [sheet, setSheet] = useState(() => character.sheet ?? emptySheet())
  const [original, setOriginal] = useState(sheet)
  const [draftPlay, setDraftPlay] = useState(character.play)
  const [saving, setSaving] = useState(false)
  const [artLoading, setArtLoading] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')
  const dirty = name !== base.name || !sameDraft(sheet, original) || !sameDraft(draftPlay, base.play)
  const independent = sheet.skills.find((skill): skill is IndependentSkill =>
    skill.function === 'Independent' && skill.id === independentId,
  )
  const entity = independent ? independent.entity ?? emptyIndependentBuild() : undefined
  const { skills, flaws } = entity ?? sheet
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
    if (entry instanceof HTMLDetailsElement) {
      entry.open = true
      const invalid = invalidEntry.current && [...entry.querySelectorAll<HTMLInputElement>('input[required]')].find(input => !input.disabled && !input.value.trim())
      invalidEntry.current = false
      const target = invalid || entry.querySelector<HTMLElement>('input[required]:not(:disabled), .tag-variable input:not([readonly]), .suggest-control input, .tag-fields select:not(:disabled)') || entry.querySelector('summary')
      for (let parent = target?.closest('details'); parent; parent = parent.parentElement?.closest('details')) parent.open = true
      target?.focus({ preventScroll: true })
      if (target) target.scrollIntoView({ block: 'center' })
    }
  })
  const [functionFilter, setFunctionFilter] = useState('')
  const [ledger, setLedger] = useState<'skills' | 'flaws'>(() => flaws.some(flaw => flaw.id === entryId) ? 'flaws' : 'skills')
  useEffect(() => {
    if (!entryId) return
    const entry = document.getElementById('build-skill-' + entryId) ?? document.getElementById('build-flaw-' + entryId)
    if (entryId === 'profile') formRef.current?.querySelector<HTMLElement>('input:not([type=file]), textarea')?.focus()
    if (entry) {
      if (entry instanceof HTMLDetailsElement) entry.open = true
      entry.querySelector<HTMLElement>('.ledger-summary')?.focus({ preventScroll: true })
      entry.scrollIntoView({ block: 'nearest' })
    }
  }, [entryId])

  const state = entityPlay(draftPlay ?? emptyPlay(), independent?.id)
  const bindings = {
    skills, tags: [...skills.flatMap((skill) => skill.tags), ...flaws.flatMap(({ tags, bane }) => bane ? [...tags, bane] : tags)],
    effects: state.effects, hasStamina: !independent,
  }
  function updateSettings(state: EntityPlay) {
    setDraftPlay((current) => editEntity(current ?? emptyPlay(), independent?.id, () => state))
  }

  function updateEntity(next: IndependentBuild) {
    if (independent) setSheet({ ...sheet, skills: updateEntry(sheet.skills, { ...independent, entity: next }) })
  }

  function updateArt(art?: string) {
    setSheet((current) => independentId ? {
      ...current,
      skills: current.skills.map((skill) => skill.id === independentId && skill.function === 'Independent'
        ? { ...skill, entity: withArt(skill.entity ?? emptyIndependentBuild(), art) } : skill),
    } : withArt(current, art))
  }

  function updateDescription(description: string) {
    setSheet((current) => independentId ? {
      ...current,
      skills: current.skills.map((skill) => skill.id === independentId && skill.function === 'Independent'
        ? { ...skill, description } : skill),
    } : { ...current, description })
  }

  function updateSkills(next: Skill[]) {
    if (!entity) {
      setSheet({ ...sheet, skills: next })
    } else if (next.every((skill): skill is SubordinateSkill => skill.function !== 'Independent')) {
      updateEntity({ ...entity, skills: next })
    }
  }

  function updateFlaws(next: Flaw[]) {
    if (entity) updateEntity({ ...entity, flaws: next })
    else setSheet({ ...sheet, flaws: next })
  }

  useEffect(() => {
    onDirtyChange(dirty || artLoading)
    if (!dirty && !artLoading) return
    function warn(event: BeforeUnloadEvent) { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => {
      onDirtyChange(false)
      window.removeEventListener('beforeunload', warn)
    }
  }, [dirty, artLoading, onDirtyChange])

  function reportSaveError(failure: unknown, fallback: string) {
    if (failure instanceof CharacterChangedError) {
      setConflict(true)
      setError('This character changed in another tab. Your draft is still visible. Discard it to reopen the latest saved sheet.')
    } else if (failure instanceof SheetValidationError) {
      setError(failure.message)
    } else {
      setError(fallback)
    }
  }

  async function save(destination?: string) {
    if (saving || conflict || artLoading) return

    let normalized: string
    try {
      normalized = normalizeCharacterName(name)
    } catch {
      setError('Enter a character name.')
      return
    }
    if (!isCharacterSheet(sheet)) {
      const invalidSkill = skills.find(skill => !isCharacterSheet({ ...emptySheet(), skills: [skill] }))
      const invalidFlaw = flaws.find(flaw => !isCharacterSheet({ ...emptySheet(), flaws: [flaw] }))
      const entry = invalidSkill ?? invalidFlaw
      if (entry) {
        setLedger(invalidSkill ? 'skills' : 'flaws')
        setSearch('')
        setFunctionFilter('')
        newEntry.current = (invalidSkill ? 'build-skill-' : 'build-flaw-') + entry.id
        invalidEntry.current = true
      }
      setError(entry ? 'Complete the required fields for ' + (entry.name.trim() || (invalidSkill ? 'the unnamed Skill' : 'the unnamed Flaw')) + '.' : 'Check the sheet fields before saving.')
      return
    }

    setError('')
    setSaving(true)
    try {
      await onSave(base, normalized, sheet, draftPlay, destination)
    } catch (failure) {
      reportSaveError(failure, 'Could not save the sheet on this device. Try again.')
    } finally {
      setSaving(false)
    }
  }

  async function discard() {
    if (dirty && !await confirmAction('Discard Draft', 'Discard the unsaved changes to this sheet?')) return
    setSaving(true)
    try {
      await onCancel(conflict)
    } catch {
      setError('Could not reopen the saved sheet. Your draft is still visible.')
    } finally {
      setSaving(false)
    }
  }

  const playDraft = draftPlay ?? emptyPlay()
  async function finish(apply: SessionChange) {
    if (saving) return
    setSaving(true)
    try {
      const next = apply(sheet, playDraft)
      const updated = await onFinish(base, apply)
      const savedSheet = updated.sheet ?? emptySheet()
      setBase(updated)
      setOriginal(savedSheet)
      setSheet(sheet === original || sameReferenceData(savedSheet, next.sheet) ? savedSheet : next.sheet)
      setDraftPlay(draftPlay === base.play || sameReferenceData(updated.play, next.play) ? updated.play : next.play)
    } catch (failure) {
      reportSaveError(failure, 'Could not finish the session.')
      throw failure
    } finally { setSaving(false) }
  }
  const marks = pendingImprovements(sheet, playDraft).filter(mark => !independent || mark.owner === independent.id)
  const matches = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase())
  const visibleSkills = skills.filter(skill => names.editingId === skill.id || (matches(skill.name) && (!functionFilter || skill.function === functionFilter)))
  const visibleFlaws = flaws.filter(flaw => names.editingId === flaw.id || matches(flaw.name))
  const listLength = ledger === 'skills' ? skills.length : flaws.length
  const displayLength = ledger === 'skills' ? visibleSkills.length : visibleFlaws.length
  const focusedKind = skills.some(skill => skill.id === entryId) ? 'skills' : flaws.some(flaw => flaw.id === entryId) ? 'flaws' : null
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
  const activeSkillIds = new Set([...skills.map(({ id }) => id), ...(!independent ? ['health', 'stamina'] : [])])
  function addEntry(kind: 'skills' | 'flaws', listKey?: string) {
    setSearch('')
    setFunctionFilter('')
    const id = crypto.randomUUID()
    const entry = { id, ...(listKey && { layoutList: listKey }), name: '', description: '', tags: [] }
    if (kind === 'skills') {
      newEntry.current = 'build-skill-' + id
      updateSkills([...skills, { ...entry, function: 'Action', total: null, buildPoints: null }])
    } else {
      newEntry.current = 'build-flaw-' + id
      updateFlaws([...flaws, { ...entry, flawPoints: null, magnitude: null, bane: null }])
    }
  }
  function ledgerHead(title: string, headingId: string, kind: 'skills' | 'flaws', listKey?: string) {
    if (focusedKind) return <h3 id={headingId} className="visually-hidden">{title}</h3>
    return <><header className="ledger-head"><h2 className="visually-hidden" id={headingId}>{title}</h2>{ledgerSwitch}
      <button type="button" className="secondary-button icon-button" onClick={() => addEntry(kind, listKey)}>
        <SheetIcon name="Plus" />{kind === 'skills' ? 'Add Skill' : 'Add Flaw'}</button></header>
      <div id="build-entries" tabIndex={-1}>{searchList}</div></>
  }
  const lists: SheetListRenderers = {
    skills: ({ title, headingId, listKey, fields, entryFields, contains, nativeFields, arranged, summaryFields }) => <section className="panel sheet-fields" aria-labelledby={headingId}>
      {ledgerHead(title, headingId, 'skills', listKey)}
      {fields}
      {names.sort((focusedKind ? skills.filter(entry => entry.id === entryId) : visibleSkills).filter(contains)).map((skill) => (
        <div key={skill.id} className="build-entry">
          <ImprovementMark skill={skill} state={state} edit={change => updateSettings(change(state))}
            blocked={skill.tags.some(t => findLinkedTag(coreReference, t)?.id.endsWith('.no-improvement'))} />
        <SkillFields skill={skill} sheet={sheet} focused={Boolean(focusedKind)} functions={functions} subordinate={Boolean(entity)} state={state} onSettingsChange={updateSettings} draftEvents={names.events(skill)}
          dirty={dirty} editIndependent={id => {
            const destination = path + '/independent/' + id + '/build'
            if (dirty) { if (formRef.current?.reportValidity()) void save(destination) }
            else void onCancel(false, destination)
          }}
          hasPlayState={skill.function === 'Independent' && (base.play?.independent.some(({ id }) => id === skill.id) ?? false)}
          onChange={(value) => updateSkills(updateEntry(skills, value))}
          onRemove={() => updateSkills(skills.filter(({ id }) => id !== skill.id))}
          entryFields={entryFields(skill.id)} summary={summaryFields?.(skill.id)} nativeFields={nativeFields} arranged={arranged}
        /></div>
      ))}
    </section>,
    flaws: ({ title, headingId, listKey, fields, entryFields, contains, nativeFields, summaryFields }) => <section className="panel sheet-fields" aria-labelledby={headingId}>
      {ledgerHead(title, headingId, 'flaws', listKey)}
      {fields}
      {names.sort((focusedKind ? flaws.filter(entry => entry.id === entryId) : visibleFlaws).filter(contains)).map((flaw) => (
        <FlawFields key={flaw.id} flaw={flaw} sheet={sheet} focused={Boolean(focusedKind)} draftEvents={names.events(flaw)}
          onChange={(value) => updateFlaws(updateEntry(flaws, value))}
          onRemove={() => updateFlaws(flaws.filter(({ id }) => id !== flaw.id))}
          entryFields={entryFields(flaw.id)} summary={summaryFields?.(flaw.id)} nativeFields={nativeFields}
        />
      ))}
    </section>,
  }

  const profileFields = <>
    <label>{independent ? 'Independent' : sheetTypeName(sheet.sheetType)} Name
      <input required value={independent?.name ?? name} onChange={event => {
        const value = event.target.value
        if (independent) setSheet({ ...sheet, skills: updateEntry(sheet.skills, { ...independent, name: value }) })
        else setName(value)
      }} />
    </label>
    <CharacterArt art={independent ? entity?.art : sheet.art} description={independent?.description ?? sheet.description}
      onLoading={setArtLoading} onChange={updateArt} onDescriptionChange={updateDescription} />
  </>
  const editor = (
    <TagLibrariesContext.Provider value={{ bindings, focusNewTag: id => { newEntry.current = 'build-tag-' + id } }}>
    <form ref={formRef} className="sheet-form" data-focused-entry={focusedKind || undefined} aria-busy={saving} onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); if (dirty) void save(); else void onCancel(false) }} onInvalid={(event) => {
      let details = (event.target as HTMLElement).closest('details')
      while (details) {
        details.open = true
        details = details.parentElement?.closest('details') ?? null
      }
    }}>
      <fieldset disabled={saving} className="sheet-edit" aria-label="Build">
        <SheetLayoutView sections={entryId === 'profile' ? ['art', 'cleanup'] : focusedKind ? [focusedKind, 'cleanup'] :
          ['character:profile', 'enemy', 'universal', ledger, 'cleanup', 'settings', 'art']} lists={lists} standard={{
        cleanup: (!independent || marks.length > 0) && <section className="panel sheet-fields" aria-labelledby="build-improvements">
          <header className="ledger-head"><h2 id="build-improvements">Improvements</h2>
            {!independent && <CleanupButton action="session" play={playDraft} sheet={sheet} revision={base.revision} onApply={finish} />}
          </header>
          {marks.length ? marks.map(mark => <p key={mark.key}>{mark.label} · Pending</p>) : <p className="sheet-note">No pending marks.</p>}
        </section>,
        art: entryId === 'profile' ? <section className="panel sheet-fields" aria-label="Identity and art">{profileFields}</section> :
          <details className="sheet-item"><summary>Identity &amp; Art</summary><div className="sheet-fields">{profileFields}</div></details>,
        enemy: (nativeFields) => !independent && isEnemy(sheet.sheetType) && <EnemyBuild sheet={sheet} settings={nativeFields}
          onChange={(enemyProfile) => setSheet({ ...sheet, enemyProfile })} />,
        'character:profile': (nativeFields) => !independent && !isEnemy(sheet.sheetType) && <CharacterBuildProfile sheet={sheet} settings={nativeFields}
          onChange={(creationPackage) => setSheet((current) => {
            const next = { ...current }
            if (creationPackage) next.creationPackage = creationPackage
            else delete next.creationPackage
            return next
          })} />,
        universal: (nativeFields) => independent && entity ? (
          <section className="sheet-grid compact-play-grid universal-build-fields" aria-label="Independent Skill details">
            <div className="panel sheet-fields">
              <h3>Health</h3>
              <p>Skill Total <strong>{skillBase(independent, skillCost(coreReference, independent), sheet, 'display').total ?? '—'}</strong></p>
              <p className="sheet-note">Health comes from the parent Build.</p>
            </div>
            <div className="panel sheet-fields">
              <h3>Independent</h3>
              <PointField label="Creation Flaw BP" value={entity.flawAllowance} onChange={(flawAllowance) =>
                updateEntity({ ...entity, flawAllowance })
              } />
              {independent.tags.length > 0 && <p className="sheet-description" aria-label="Independent Tags">
                {independent.tags.map((tag) => `[${tagDisplayName(tag)}]`).join(' ')}
              </p>}
            </div>
          </section>
        ) : (
          <>
            <section className="panel sheet-fields" aria-labelledby="universal-edit">
              <h2 id="universal-edit">Universal Skills</h2>
              <NativeFields section="universal" mode="build" settings={nativeFields} views={Object.fromEntries(
                (['health', 'stamina'] as const).map((kind) => [kind, (label?: string) => (
                  <fieldset className="panel sheet-fields universal-value" aria-label={label ?? (kind === 'health' ? 'Health' : 'Stamina')}>
                    <legend><ImprovementMark skill={{ id: kind, name: kind === 'health' ? 'Health' : 'Stamina' }} state={state} edit={change => updateSettings(change(state))} /> {label ?? (kind === 'health' ? 'Health' : 'Stamina')}</legend>
                    <p>Skill Total <strong>{sheetUniversalTotal(sheet, kind, 'display') ?? '—'}</strong></p>
                    <PointField label="Build Points" value={universalTotal(sheet[kind])} onChange={(buildPoints) =>
                      setSheet({ ...sheet, [kind]: { total: null, buildPoints } })
                    } />
                    <BuildCounters state={state} skill={{ id: kind, name: kind === 'health' ? 'Health' : 'Stamina' }} onChange={updateSettings} />
                  </fieldset>
                )]),
              )} defaults={(draw) => <div className="sheet-grid compact-play-grid universal-build-fields">
                {draw('health')}{draw('stamina')}
              </div>} />
            </section>
          </>
        ),
        settings: (nativeFields) => <section className="panel sheet-fields" aria-labelledby="settings-title">
          <h2 id="settings-title" tabIndex={-1}>Settings</h2>
          <NativeFields section="settings" mode="build" settings={nativeFields} views={{
            type: (label) => !independent && <label>{label ?? 'Sheet Type'}
            <select value={sheetTypeOptionKey(sheet.sheetType)} onChange={(event) => {
              if (!sheetTypes.has(event.target.value)) return
              const next = { ...sheet }
              const sheetType = sheetTypes.get(event.target.value)
              if (sheetType) next.sheetType = sheetType
              else delete next.sheetType
              setSheet(next)
            }}>
              {[...sheetTypes].map(([key, type]) => <option key={key} value={key}>
                {sheetTypeName(type)}
              </option>)}
            </select>
          </label>,
            defeat: (label) => <>
              <PlayNumber onClear={() => updateSettings({ ...state, defeatThreshold: null })} label={label ?? 'Defeat Threshold Override'} value={state.defeatThreshold}
                onChange={(defeatThreshold) => updateSettings({ ...state, defeatThreshold })} />
              {state.defeatThreshold !== null && <button type="button" className="secondary-button"
                onClick={() => updateSettings({ ...state, defeatThreshold: null })}>Use Calculated Defeat Threshold</button>}
            </>,
            ap: (label) => !independent && <>
                <PlayNumber onClear={() => updateSettings({ ...state, apThreshold: null })} label={label ?? 'Action Point Threshold Override'} value={state.apThreshold}
                  onChange={(apThreshold) => updateSettings({ ...state, apThreshold })} />
                {state.apThreshold !== null && <button type="button" className="secondary-button"
                  onClick={() => updateSettings({ ...state, apThreshold: null })}>Use Calculated Action Point Threshold</button>}
            </>,
            static: (label) => <Check label={label ?? 'Allow adding Static Banes and Boons'} caption={label ?? 'Allow adding Static Banes and Boons'}
              checked={(entity ?? sheet).showStaticAddButtons === true} onChange={(showStaticAddButtons) => {
                if (entity) updateEntity({ ...entity, showStaticAddButtons })
                else setSheet({ ...sheet, showStaticAddButtons })
              }} />,
          }} defaults={(draw) => <>
            {draw('type')}
            <details className="sheet-item">
              <summary>Optional Overrides</summary>
              <div className="sheet-fields">
                {draw('defeat')}{draw('ap')}
                {independent && entity && <>
                <Check label="Override Autonomous AP" caption="Override Autonomous AP" checked={entity.autonomousOverride !== undefined}
                  onChange={(checked) => {
                    const next = { ...entity }
                    if (checked) next.autonomousOverride = !hasAutonomousTag(coreReference, independent)
                    else delete next.autonomousOverride
                    updateEntity(next)
                  }} />
                {entity.autonomousOverride !== undefined && <Check label="Enable Autonomous AP" caption="Enable Autonomous AP"
                  checked={entity.autonomousOverride}
                  onChange={(autonomousOverride) => updateEntity({ ...entity, autonomousOverride })} />}
              </>}
              </div>
            </details>
            {draw('static')}
            <BuildCounters state={state} activeSkills={activeSkillIds} onChange={updateSettings} />
          </>} />
        </section>,
        }} />
      </fieldset>
      <div className="backup-actions build-savebar">{error && <p role="alert" className="notice">{error}</p>}<small>{dirty ? 'Unsaved changes' : 'Saved on this device'}</small>
        <button className="primary-button" disabled={saving || conflict || artLoading}>{saving ? 'Saving…' : dirty ? 'Save Sheet' : 'Done'}</button>
        {(dirty || conflict) && <button type="button" className="secondary-button" disabled={saving} onClick={discard}>Discard Draft</button>}
      </div>
    </form>
    </TagLibrariesContext.Provider>
  )
  if (!path) return editor
  return <div inert={saving}><PlaySheet character={{ ...base, name, sheet, play: draftPlay }} independent={independent} path={path} screen="build"
    heading={focusedKind === 'skills' ? 'Skill Editor' : focusedKind === 'flaws' ? 'Flaw Editor' : undefined}
    onEndScene={finish}
    onChange={async change => { setDraftPlay(current => change(current ?? emptyPlay())) }}>{editor}</PlaySheet></div>
}
