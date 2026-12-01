import { sameReferenceData } from '@mutts/core/library/content-pack'
import { pendingImprovements } from '../library/session-improvement'
import { PlaySheet } from './PlaySheet'
import type { SessionChange } from '../library/session-improvement'
import type { SummaryFields } from './sheet-display'
import { NativeFields } from './NativeFields'
import type { FieldViews } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import { CharacterBuildProfile } from './CharacterBuildProfile'
import { setLayoutValue } from '@mutts/core/domain/sheet-layout'
import { SheetLayoutView } from './SheetLayoutView'
import type { SheetListRenderers } from './SheetLayoutView'
import type { EditEntity } from './EffectAndCounters'
import { conditionChoices, Conditions, ImprovementMark } from './EffectAndCounters'
import { PlayCleanup, PlayControls } from './PlayControls'
import { isEnemy, sheetTypeKey, sheetTypeName, sheetTypeOptionKey } from '@mutts/core/domain/sheet-type'
import { sheetTypeOptions } from './sheet-types'
import { EnemyBuild } from './EnemyBuild'
import { Check } from './Check'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { editEntity, emptyPlay, entityPlay } from '@mutts/core/domain/play'
import type { EntityPlay, PlayState } from '@mutts/core/domain/play'
import { effectiveThresholds, modifiedTotal, sheetFlawMagnitude, sheetUniversalTotal, skillBase, universalTotal } from '@mutts/core/library/skill-totals'
import { automaticCounters, hasAutonomousTag } from '@mutts/core/library/skill-trackers'
import { skillTargets } from '@mutts/core/library/automatic-play'
import { BuildCounters, CharacterArt } from './BuildOptions'
import { PlayNumber, stepValue } from './PlayNumber'
import { Fragment, useContext, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { normalizeCharacterName } from '@mutts/core/domain/character'
import type { Character } from '@mutts/core/domain/character'
import { categoryOrder, emptyIndependentBuild, emptySheet, packLockKey, sheetPackLocks, skillFunctions, tagCategories } from '@mutts/core/domain/sheet'
import type { CharacterSheet, Flaw, IndependentBuild, IndependentSkill, ManualTag, PackLock, Skill, SkillFunction, SubordinateSkill, TagCategory } from '@mutts/core/domain/sheet'
import { isCharacterSheet } from '@mutts/core/domain/sheet-validation'
import { skillCost, flawCost, editableTagCost, usesNestedCost } from '@mutts/core/library/build-cost'
import { flawWarnings, skillWarnings } from '@mutts/core/library/build-warnings'
import { CharacterPackError, reviewCharacterPacks } from '@mutts/core/library/character-packs'
import type { ContentPack } from '@mutts/core/library/content-pack'
import type { PackMigrationRequest } from '../library/pack-migration'
import { bundledPackEnvironment, conditionCatalogKey, coreReference } from '../library/core'
import { findLinkedTag } from '@mutts/core/library/reference'
import { BuildCostPreview } from './BuildCostPreview'
import { BuildWarnings } from './BuildWarnings'
import { CatalogTagPicker } from './CatalogTagPicker'
import { CharacterPackSelection } from './CharacterPackSelection'
import { TagLibrariesContext } from './TagLibraries'
import { TagParameterInput } from './TagParameterInput'
import { NestedCostBinding, withNestedBinding } from './NestedCostBinding'
import { buildBindingNames, manualBindingNames } from './binding-suggestions'
import { SuggestInput, textSuggestions } from './SuggestInput'
import { useDraftNameOrder, useDraftOrder } from './alphabetical'
import { displayedTotal, flawLabel, orderedTags, skillLabel } from './sheet-display'
import { CharacterChangedError } from '../storage/characters'
import { listInstalledPacks } from '../storage/content-packs'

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

function withArt<T extends { art?: string }>(entry: T, art?: string): T {
  const next = { ...entry }
  if (art) next.art = art
  else delete next.art
  return next
}

function PointField({ label, value, onChange }: { label: string; value: number | null; onChange: Change<number> }) {
  return <PlayNumber live label={label} value={value} onChange={onChange}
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
  const { installed, bindings } = useContext(TagLibrariesContext)
  const localPack = reference && installed.find(({ manifest }) => packLockKey(manifest) === packLockKey(reference))
  const localTag = localPack && localPack.tags.find(({ id, category }) => id === reference.definitionId && category === tag.category)
  const definition = localTag || findLinkedTag(coreReference, tag)
  const parameters = definition?.parameters ?? []
  const cost = editableTagCost(coreReference, tag, installed)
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
    <details className="sheet-item tag-editor" {...draftEvents}>
      <summary>{tagDisplayName(tag) || 'New Tag'}</summary>
      <fieldset className="tag-fields sheet-fields">
        <legend>{tag.category === 'Bane' && !categories ? 'Bane Tag' : 'Tag'}</legend>
        <div className="sheet-grid">
          <label>Name
            <input required disabled={Boolean(reference)} value={reference ? tagDisplayName(tag) : tag.label} onChange={(event) => onChange({ ...tag, label: event.target.value })} />
          </label>
          {categories && (
            <label>Category
              <select
                value={tag.category ?? ''}
                disabled={Boolean(reference)}
                onChange={(event) => {
                  const category = tagCategories.find((item) => item === event.target.value) ?? null
                  onChange({ ...tag, category })
                }}
              >
                <option value="">Custom or uncategorized</option>
                {categories.map((category) => <option key={category}>{category}</option>)}
              </select>
            </label>
          )}
        </div>
        {reference ? (
          <label>Cost
            <input disabled value={cost ?? reference.snapshot.printedCost} />
          </label>
        ) : <PlayNumber live label="Cost" min={-Number.MAX_SAFE_INTEGER} value={cost} onChange={(cost) => onChange({ ...tag, cost })} />}
        {confirmCredit && cost !== null && <Check label={creditCaption} caption={creditCaption} checked={tag.creditConfirmed ?? false}
          onChange={(creditConfirmed) => onChange({ ...tag, creditConfirmed })} />}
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
            <button type="button" className="secondary-button" onClick={() => {
              if (!window.confirm('Edit this Tag? Saving the sheet will unlink it from the Tag Library. Its label, category, cost, and variables will be kept.')) return
              const { id, label, category, variables } = tag
              onChange({ id, label, category, variables: tag.nestedTag
                ? [...variables.filter(({ name }) => name !== 'X'), { name: 'X', value: tagDisplayName(tag.nestedTag) }]
                : variables, cost })
            }}>Edit Tag</button>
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

function TagList({ tags, categories, functionTag, flaw = false, onChange }: {
  tags: ManualTag[]
  categories: readonly TagCategory[]
  functionTag?: SkillFunction
  flaw?: boolean
  onChange: Change<ManualTag[]>
}) {
  const drafts = useDraftOrder<ManualTag>()
  return (
    <>
      {orderedTags(tags, functionTag ? categoryOrder[functionTag] : categories, drafts.sortKey).map((tag) => (
        <TagFields key={tag.id} tag={tag} categories={categories} draftEvents={drafts.events(tag)}
          onChange={(value) => onChange(updateEntry(tags, value))}
          onRemove={() => onChange(tags.filter(({ id }) => id !== tag.id))}
        />
      ))}
      <CatalogTagPicker categories={categories} functionTag={functionTag}
        buttonLabel={flaw ? 'Add Flaw Tag' : undefined} customButtonLabel={flaw ? 'Add Custom Flaw Tag' : undefined}
        onCopy={(tag) => onChange([...tags, tag])} onAddCustom={() => onChange([...tags, newTag()])}
      />
    </>
  )
}

function confirmRemoveIndependentBuild(skill: Skill, hasPlayState: boolean) {
  const entity = skill.function === 'Independent' ? skill.entity : undefined
  if (hasPlayState) return window.confirm(`Remove ${skill.name}’s subordinate build and play data? Saving applies this removal.`)
  if (!entity || (!entity.skills.length && !entity.flaws.length && entity.flawAllowance === null)) return true
  return window.confirm(`Remove the subordinate build for ${skill.name}? Saving will remove its Skills and Flaws from the character.`)
}

function SkillFields({ skill, sheet, functions, subordinate, hasPlayState, onChange, onRemove, state, onSettingsChange, draftEvents, entryFields, nativeFields, arranged, summary }: {
  skill: Skill
  functions: readonly SkillFunction[]
  subordinate: boolean
  hasPlayState: boolean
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
  const { installed } = useContext(TagLibrariesContext)
  const cost = skillCost(coreReference, skill, installed)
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
      <select value={skill.function} onChange={(event) => {
        const kind = functions.find((item) => item === event.target.value)
        if (kind && kind !== skill.function && confirmRemoveIndependentBuild(skill, hasPlayState)) onChange(selectFunction(skill, kind))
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
    <details id={"build-skill-" + skill.id} className="sheet-item" {...draftEvents}>
      <summary>{skillLabel(skill, tags, displayedTotal(values.total), values.magnitude, summary)}</summary>
      <div className="sheet-fields">
        <NativeFields section="skills" entryId={skill.id} mode="build" settings={nativeFields} views={views} defaults={(draw) => <>
          <div className="sheet-grid">
            {draw('name')}{draw('function')}{draw('bp')}{draw('total')}{draw('magnitude')}{draw('remainder')}{costNote}
          </div>
          {draw('description')}{draw('tags-divider')}{draw('tags')}{draw('review-divider')}{draw('review')}
          {draw('counters-divider')}{draw('counters')}{draw('remove-divider')}
        </>} />
        {(arranged || !!nativeFields?.length) && costNote}
        {entryFields}
        {skill.function === 'Independent' && <p className="sheet-note">Save this sheet, then open this Skill’s sheet in Play to edit its Skills and Flaws.</p>}
        <button type="button" className="secondary-button" onClick={() => {
          if (confirmRemoveIndependentBuild(skill, hasPlayState)) onRemove()
        }}>Remove Skill</button>
      </div>
    </details>
  )
}

function FlawFields({ flaw, sheet, onChange, onRemove, draftEvents, entryFields, nativeFields, summary }: {
  flaw: Flaw; sheet: CharacterSheet; onChange: Change<Flaw>; onRemove: () => void; draftEvents: DraftEvents; entryFields?: ReactNode; nativeFields?: NativeFieldSetting[]; summary?: SummaryFields
}) {
  const { installed } = useContext(TagLibrariesContext)
  const cost = flawCost(coreReference, flaw, installed)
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
          <TagFields tag={flaw.bane}
            onChange={(bane) => onChange({ ...flaw, bane })}
            onRemove={() => onChange({ ...flaw, bane: null })}
          />
        ) : (
          <div className="sheet-fields" role="region" aria-label="Bane Tag">
            <CatalogTagPicker categories={['Bane']} buttonLabel="Add Bane Tag" customButtonLabel="Add Custom Bane Tag"
              onCopy={(bane) => onChange({ ...flaw, bane })} onAddCustom={() => onChange({ ...flaw, bane: newTag('Bane') })}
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
    <details className="sheet-item flaw-editor" {...draftEvents}>
      <summary>{flawLabel(flaw, tags, magnitude, summary)}</summary>
      <div className="sheet-fields">
        <NativeFields section="flaws" entryId={flaw.id} mode="build" settings={nativeFields} views={views} defaults={(draw) => <>
          <div className="sheet-grid">{draw('name')}{draw('points')}{draw('magnitude')}</div>
          {draw('description')}{draw('tags-divider')}{draw('tags')}{draw('review-divider')}{draw('review')}{draw('remove-divider')}
        </>} />
        {entryFields}
        <button type="button" className="secondary-button" onClick={onRemove}>Remove Flaw</button>
      </div>
    </details>
  )
}

export function BuildSheet({ character, independentId, path, entryId, onFinish, onSave, onMigrate, onCancel, onDirtyChange }: {
  character: Character
  independentId?: string
  path?: string
  entryId?: string
  onFinish?: (base: Character, change: SessionChange) => Promise<Character>
  onSave: (base: Character, name: string, sheet: CharacterSheet, selectedPacks: PackLock[], play?: PlayState) => Promise<void>
  onMigrate: (base: Character, request: PackMigrationRequest) => Promise<void>
  onCancel: (reload: boolean) => Promise<void>
  onDirtyChange: Change<boolean>
}) {
  const [base, setBase] = useState(character)
  const [name, setName] = useState(character.name)
  const [sheet, setSheet] = useState(() => character.sheet ?? emptySheet())
  const [original, setOriginal] = useState(sheet)
  const [draftPlay, setDraftPlay] = useState(character.play)
  const [originalPacks] = useState(() => character.selectedPacks ?? [])
  const [selectedPacks, setSelectedPacks] = useState(originalPacks)
  const [installed, setInstalled] = useState<ContentPack[] | null>(null)
  const [packsFailed, setPacksFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [artLoading, setArtLoading] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')
  const dirty = name !== base.name || sheet !== original || selectedPacks !== originalPacks || draftPlay !== base.play
  const reviewedPacks = installed && reviewCharacterPacks(selectedPacks, sheetPackLocks(sheet), installed, bundledPackEnvironment)
  const independent = sheet.skills.find((skill): skill is IndependentSkill =>
    skill.function === 'Independent' && skill.id === independentId,
  )
  const entity = independent ? independent.entity ?? emptyIndependentBuild() : undefined
  const { skills, flaws } = entity ?? sheet
  const sheetTypes = sheetTypeOptions(installed ?? [], sheet.sheetType)
  const functions = entity ? skillFunctions.filter((kind) => kind !== 'Independent') : skillFunctions
  const names = useDraftNameOrder()
  const [search, setSearch] = useState('')
  const [ledger, setLedger] = useState<'skills' | 'flaws'>('skills')
  useEffect(() => {
    if (!entryId) return
    const entry = document.getElementById('build-skill-' + entryId)
    if (entry instanceof HTMLDetailsElement) { entry.open = true; entry.querySelector('summary')?.focus(); entry.scrollIntoView({ block: 'center' }) }
  }, [entryId, installed])

  const state = entityPlay(draftPlay ?? emptyPlay(), independent?.id)
  const selected = reviewedPacks?.pickerPacks ?? []
  const bindings = {
    skills, tags: [...skills.flatMap((skill) => skill.tags), ...flaws.flatMap(({ tags, bane }) => bane ? [...tags, bane] : tags)],
    effects: state.effects, packs: selected, hasStamina: !independent,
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
    let active = true
    listInstalledPacks().then(
      (packs) => { if (active) setInstalled(packs) },
      () => { if (active) setPacksFailed(true) },
    )
    return () => { active = false }
  }, [])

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
    } else if (failure instanceof CharacterPackError) {
      setError(failure.message)
    } else {
      setError(fallback)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving || conflict || artLoading) return

    let normalized: string
    try {
      normalized = normalizeCharacterName(name)
    } catch {
      setError('Enter a character name.')
      return
    }
    if (!isCharacterSheet(sheet)) {
      setError('Check that Skills, Flaws, Tags, and variables have names and that entered numbers are whole and nonnegative.')
      return
    }

    setError('')
    setSaving(true)
    try {
      await onSave(base, normalized, sheet, selectedPacks, draftPlay)
    } catch (failure) {
      reportSaveError(failure, 'Could not save the sheet on this device. Try again.')
    } finally {
      setSaving(false)
    }
  }

  async function applyMigration(request: PackMigrationRequest) {
    if (dirty || saving || conflict || artLoading) return
    setError('')
    setSaving(true)
    try {
      await onMigrate(base, request)
    } catch (failure) {
      reportSaveError(failure, 'Could not apply the migration. Try again.')
    } finally {
      setSaving(false)
    }
  }

  async function discard() {
    setSaving(true)
    try {
      await onCancel(conflict)
    } catch {
      setError('Could not reopen the saved sheet. Your draft is still visible.')
    } finally {
      setSaving(false)
    }
  }

  const layout = !independent && typeof sheet.sheetType === 'object' ? sheet.sheetType.definition.layout : undefined
  const BuildEntry = layout ? Fragment : "div"
  const playDraft = draftPlay ?? emptyPlay()
  const editRoot: EditEntity = (change) =>
    setDraftPlay((current) => editEntity(current ?? emptyPlay(), undefined, change))
  const conditions = { state, catalog: conditionChoices(installed ?? [], selectedPacks, sheet.sheetType), edit: editRoot, inBuild: true, targets: skillTargets(skills), bindings,
    sources: [...skills, ...flaws].map(({ name }) => name), showStaticAddButtons: sheet.showStaticAddButtons === true }

  async function finish(apply: SessionChange) {
    if (!onFinish || saving) return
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
  const marks = pendingImprovements(sheet, playDraft, installed ?? []).filter(mark => !independent || mark.owner === independent.id)
  const improvements = <div className="panel sheet-fields"><h2>Improvements</h2>
    {marks.length ? marks.map(mark => <p key={mark.key}>{mark.label} · Pending</p>) : <p className="sheet-note">No pending marks.</p>}
    {!independent && <PlayCleanup actions="session" installed={installed ?? []} sheet={sheet} play={playDraft} revision={base.revision}
      onFinish={onFinish && finish} save={change => setDraftPlay(current => change(current ?? emptyPlay()))} />}
  </div>
  const searchList = <div className="build-ledger-tools"><div>{(['skills', 'flaws'] as const).map(kind =>
    <button type="button" key={kind} className="secondary-button" aria-pressed={ledger === kind} onClick={() => { setLedger(kind); setSearch('') }}>
      {kind === 'skills' ? 'Skills' : 'Flaws'} · {kind === 'skills' ? skills.length : flaws.length}</button>)}</div>
    <label>Search {ledger === 'skills' ? 'Skills' : 'Flaws'}<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label></div>
  const matches = (name: string) => !!layout || name.toLowerCase().includes(search.trim().toLowerCase())
  const activeSkillIds = new Set([...skills.map(({ id }) => id), ...(!independent ? ['health', 'stamina'] : [])])
  const lists: SheetListRenderers = {
    skills: ({ title, headingId, listKey, fields, entryFields, contains, nativeFields, arranged, summaryFields }) => <section className="panel sheet-fields" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {!layout && searchList}
      {fields}
      {names.sort(skills.filter(contains).filter(s => matches(s.name))).map((skill) => (
        <BuildEntry key={skill.id} {...(!layout && { className: 'build-entry' })}>
          {!layout && <ImprovementMark skill={skill} state={state} edit={change => updateSettings(change(state))}
            blocked={skill.tags.some(t => findLinkedTag(coreReference, t)?.id.endsWith('.no-improvement'))} />}
        <SkillFields skill={skill} sheet={sheet} functions={functions} subordinate={Boolean(entity)} state={state} onSettingsChange={updateSettings} draftEvents={names.events(skill)}
          hasPlayState={skill.function === 'Independent' && (base.play?.independent.some(({ id }) => id === skill.id) ?? false)}
          onChange={(value) => updateSkills(updateEntry(skills, value))}
          onRemove={() => updateSkills(skills.filter(({ id }) => id !== skill.id))}
          entryFields={entryFields(skill.id)} summary={summaryFields?.(skill.id)} nativeFields={nativeFields} arranged={arranged}
        /></BuildEntry>
      ))}
      <button type="button" className="secondary-button" onClick={() => {
        setSearch('')
        updateSkills([...skills, {
          id: crypto.randomUUID(), ...(listKey && { layoutList: listKey }), name: '', description: '', function: 'Action', total: null, buildPoints: null, tags: [],
        }])
      }}>Add Skill</button>
    </section>,
    flaws: ({ title, headingId, listKey, fields, entryFields, contains, nativeFields, summaryFields }) => <section className="panel sheet-fields" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {!layout && searchList}
      {fields}
      {names.sort(flaws.filter(contains).filter(f => matches(f.name))).map((flaw) => (
        <FlawFields key={flaw.id} flaw={flaw} sheet={sheet} draftEvents={names.events(flaw)}
          onChange={(value) => updateFlaws(updateEntry(flaws, value))}
          onRemove={() => updateFlaws(flaws.filter(({ id }) => id !== flaw.id))}
          entryFields={entryFields(flaw.id)} summary={summaryFields?.(flaw.id)} nativeFields={nativeFields}
        />
      ))}
      <button type="button" className="secondary-button" onClick={() => {
        setSearch('')
        updateFlaws([...flaws, {
          id: crypto.randomUUID(), ...(listKey && { layoutList: listKey }), name: '', description: '', flawPoints: null, magnitude: null, tags: [], bane: null,
        }])
      }}>Add Flaw</button>
    </section>,
    banes: (list) => layout && <Conditions {...conditions} kind="Bane" list={list} />,
    boons: (list) => layout && <Conditions {...conditions} kind="Boon" list={list} />,
    counters: (list) => layout && <section className="panel sheet-fields" aria-labelledby={list.headingId}>
      <h2 id={list.headingId}>{list.title}</h2>
      {list.fields}
      <BuildCounters state={state} activeSkills={activeSkillIds} onChange={updateSettings} list={list} />
    </section>,
  }

  const editor = (
    <TagLibrariesContext.Provider value={{ installed: installed ?? [], selected, bindings }}>
    <form className="sheet-form" aria-busy={saving} onSubmit={save} onInvalid={(event) => {
      let details = (event.target as HTMLElement).closest('details')
      while (details) {
        details.open = true
        details = details.parentElement?.closest('details') ?? null
      }
    }}>
      <fieldset disabled={saving} className="sheet-edit" aria-label="Build">
        <SheetLayoutView layout={layout} sections={layout ? undefined : ['character:profile', 'enemy', 'universal', ledger, 'identity', 'art', 'settings']} mode="build" scope={sheetTypeKey(sheet.sheetType)} sheet={sheet} state={state} lists={lists}
          onChange={(field, value, entryId) => setSheet((current) => ({
            ...current, layoutValues: setLayoutValue(current.layoutValues, sheetTypeKey(current.sheetType), field.id, value, entryId),
          }))} standard={{
        identity: (nativeFields) => !independent && <section className="panel sheet-fields" aria-label="Character details">
          <NativeFields section="identity" mode="build" settings={nativeFields} views={{
            name: (label) => <label>{label ?? `${sheetTypeName(sheet.sheetType)} Name`}
              <input required value={name} onChange={(event) => setName(event.target.value)} />
            </label>,
          }} />
        </section>,
        enemy: (nativeFields) => !independent && isEnemy(sheet.sheetType) && <EnemyBuild sheet={sheet} settings={nativeFields}
          onChange={(enemyProfile) => setSheet({ ...sheet, enemyProfile })} />,
        'character:profile': (nativeFields) => !independent && !isEnemy(sheet.sheetType) && <CharacterBuildProfile sheet={sheet} settings={nativeFields}
          onChange={(creationPackage) => setSheet((current) => {
            const next = { ...current }
            if (creationPackage) next.creationPackage = creationPackage
            else delete next.creationPackage
            return next
          })} />,
        art: (nativeFields) => <CharacterArt art={independent ? entity?.art : sheet.art} description={independent?.description ?? sheet.description}
          settings={nativeFields} onLoading={setArtLoading} onChange={updateArt} onDescriptionChange={updateDescription} />,
        universal: (nativeFields) => independent && entity ? (
          <section className="sheet-grid compact-play-grid universal-build-fields" aria-label="Independent Skill details">
            <div className="panel sheet-fields">
              <h3>Health</h3>
              <p>Skill Total <strong>{skillBase(independent, skillCost(coreReference, independent, installed ?? []), sheet, 'display').total ?? '—'}</strong></p>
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
                  <fieldset className="panel sheet-fields universal-value">
                    <legend>{label ?? (kind === 'health' ? 'Health' : 'Stamina')}</legend>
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
        trackers: (nativeFields) => layout && <PlayControls mode="build" settings={nativeFields} state={state} play={playDraft} enemy={isEnemy(sheet.sheetType)}
          thresholds={effectiveThresholds(state,
            modifiedTotal(sheetUniversalTotal(sheet, 'health'), { id: 'health', universal: true }, state.effects, conditionCatalogKey),
            modifiedTotal(sheetUniversalTotal(sheet, 'stamina'), { id: 'stamina', universal: true }, state.effects, conditionCatalogKey), sheet, 'display')}
          independent={false} autonomous={false} edit={editRoot} editParent={editRoot} />,
        wealth: (nativeFields) => layout && <section className="panel sheet-fields play-wealth" aria-label="Wealth">
          <NativeFields section="wealth" mode="build" settings={nativeFields} views={{
            wealth: (label) => <PlayNumber label={label ?? 'Wealth'} value={playDraft.wealth ?? 0}
            onChange={(wealth) => setDraftPlay((current) => ({ ...(current ?? emptyPlay()), wealth }))}
            onStep={(delta) => setDraftPlay((current) => ({ ...(current ?? emptyPlay()), wealth: stepValue(current?.wealth ?? 0, delta) }))} />,
          }} />
        </section>,
        cleanup: layout && <PlayCleanup onFinish={onFinish && finish} play={playDraft} sheet={sheet} installed={installed ?? []} revision={character.revision}
          save={(change) => setDraftPlay((current) => change(current ?? emptyPlay()))} />,
        settings: (nativeFields) => <section className="panel sheet-fields" aria-labelledby="settings-title">
          <h2 id="settings-title">Settings</h2>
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
                {sheetTypeName(type)}{typeof type === 'object' ? ` · ${type.packId} ${type.contentVersion}` : ''}
              </option>)}
            </select>
          </label>,
            packs: (label) => !independent && <CharacterPackSelection title={label} selected={selectedPacks} installed={installed} loadFailed={packsFailed}
              issues={reviewedPacks?.issues ?? []} onChange={setSelectedPacks} sheet={sheet} play={base.play}
              migration={{ characterId: base.id, revision: base.revision, canApply: !dirty && !conflict && !artLoading, onApply: applyMigration }} />,
            defeat: (label) => <>
              <PlayNumber live label={label ?? 'Defeat Threshold Override'} value={state.defeatThreshold}
                onChange={(defeatThreshold) => updateSettings({ ...state, defeatThreshold })} />
              {state.defeatThreshold !== null && <button type="button" className="secondary-button"
                onClick={() => updateSettings({ ...state, defeatThreshold: null })}>Use Calculated Defeat Threshold</button>}
            </>,
            ap: (label) => !independent && <>
                <PlayNumber live label={label ?? 'Action Point Threshold Override'} value={state.apThreshold}
                  onChange={(apThreshold) => updateSettings({ ...state, apThreshold })} />
                {state.apThreshold !== null && <button type="button" className="secondary-button"
                  onClick={() => updateSettings({ ...state, apThreshold: null })}>Use Calculated Action Point Threshold</button>}
            </>,
            static: (label) => <Check label={label ?? 'Add Static Bane/Boon Buttons'} caption={label ?? 'Add Static Bane/Boon Buttons'}
              checked={(entity ?? sheet).showStaticAddButtons === true} onChange={(showStaticAddButtons) => {
                if (entity) updateEntity({ ...entity, showStaticAddButtons })
                else setSheet({ ...sheet, showStaticAddButtons })
              }} />,
          }} defaults={(draw) => <>
            {draw('type')}{draw('packs')}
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
                {draw('static')}
                {!layout && <BuildCounters state={state} activeSkills={activeSkillIds} onChange={updateSettings} />}
              </div>
            </details>
          </>} />
        </section>,
        }} />
        {!layout && improvements}
      </fieldset>
      {error && <p role="alert" className="notice">{error}</p>}
      <div className="backup-actions">
        <button className="primary-button" disabled={saving || conflict || artLoading}>{saving ? 'Saving…' : 'Save Sheet'}</button>
        <button type="button" className="secondary-button" disabled={saving} onClick={discard}>
          {dirty || conflict ? 'Discard Draft' : 'Cancel'}
        </button>
      </div>
    </form>
    </TagLibrariesContext.Provider>
  )
  if (!path) return editor
  return <div inert={saving}><PlaySheet character={{ ...base, name, sheet, play: draftPlay }} independent={independent} path={path} screen="build"
    onChange={async change => { setDraftPlay(current => change(current ?? emptyPlay())) }}>{editor}</PlaySheet></div>
}
