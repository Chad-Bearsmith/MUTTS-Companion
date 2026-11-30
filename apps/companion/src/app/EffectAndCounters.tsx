import { packLockKey } from '@mutts/core/domain/sheet'
import type { PackLock } from '@mutts/core/domain/sheet'
import type { SheetType } from '@mutts/core/domain/sheet-type'
import { reviewCharacterPacks } from '@mutts/core/library/character-packs'
import type { ContentPack } from '@mutts/core/library/content-pack'
import { summaryText } from './sheet-display'
import type { SummaryFields } from './sheet-display'
import { NativeFields } from './NativeFields'
import type { FieldViews } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { SheetMode } from '@mutts/core/domain/sheet-layout'
import type { ListRender } from './SheetLayoutView'
import { useId, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import type { Effect, EntityPlay, SkillTracker } from '@mutts/core/domain/play'
import { bundledPackEnvironment, conditionCatalogKey, conditionPin, coreConditions } from '../library/core'
import type { ConditionDefinition } from '@mutts/core/library/condition-reference'
import { conditionTargetKind } from '@mutts/core/library/automatic-play'
import type { skillTargets } from '@mutts/core/library/automatic-play'
import { applyIncomingModifiers, conditionId } from '@mutts/core/library/skill-totals'
import { Check } from './Check'
import { PlayNumber, stepValue } from './PlayNumber'
import { alphabetical } from './alphabetical'
import { conditionBindingNames } from './binding-suggestions'
import type { BindingOptions } from './binding-suggestions'
import { SuggestInput, textSuggestions } from './SuggestInput'

export type EditEntity = (edit: (state: EntityPlay) => EntityPlay) => void
export interface SkillChoice { id: string; name: string }

type Targets = ReturnType<typeof skillTargets>

type ConditionChoice = { key: string; definition: ConditionDefinition; pin: PackLock; pack?: string }

export function conditionChoices(installed: readonly ContentPack[], selected: readonly PackLock[], type?: SheetType): ConditionChoice[] {
  const roots = typeof type === 'object' && !selected.some(({ packId }) => packId === type.packId) ? [...selected, type] : selected
  const { pickerPacks } = reviewCharacterPacks(roots, [], installed, bundledPackEnvironment)
  return [
    ...coreConditions.conditions.filter(({ label }) => label !== 'Z').map((definition) => ({ key: definition.id, definition, pin: conditionPin })),
    ...pickerPacks.flatMap(({ manifest, conditions }) => conditions.map((definition) => ({
      key: packLockKey(manifest) + '/' + definition.id, definition,
      pin: { packId: manifest.packId, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision },
      pack: manifest.displayName + ' ' + manifest.contentVersion,
    }))),
  ]
}

function conditionTargets(targets: Targets, automation: Effect['automation'], coreKind: ReturnType<typeof conditionTargetKind>) {
  if (automation?.target === 'skill') return targets.filter(({ detail }) => detail === 'Skill')
  if (automation?.target === 'function') return targets.filter(({ detail }) => detail === 'Function')
  if (automation?.target === 'tag' || automation?.target === 'chosen') {
    const families = new Map<string, Targets[number]>()
    for (const option of targets.filter(({ detail }) => detail === 'Tag')) {
      const id = option.id.split('?')[0]
      if (id === option.id) continue
      const family = families.get(id)
      const label = (option.baseLabel ?? option.label) + ' (any variables)'
      families.set(id, { ...option, id, label: family?.label ?? label,
        affected: [...new Set([...(family?.affected ?? []), ...option.affected])] })
    }
    return [...(automation.target === 'tag' ? targets.filter(({ detail }) => detail === 'Tag') : targets), ...families.values()]
  }
  return coreKind === 'skill'
    ? targets.filter(({ detail, id }) => detail === 'Skill' && id !== 'skill:health' && id !== 'skill:stamina') : targets
}

function TargetField({ label, targets, value, empty, onChange }: {
  label: string
  targets: Targets
  value: string
  empty: string
  onChange: (value: string) => void
}) {
  return (
    <SuggestInput label={label} value={value} selectOnly placeholder={value ? 'Saved target unavailable' : empty}
      choices={[{ value: '', label: empty }, ...targets.map(({ id, label, detail, category }) =>
        ({ value: id, label, detail: category ?? detail }))]} onChange={onChange} />
  )
}

function SavedSuggestion({ label, value, names, onSave }: {
  label: string
  value: string
  names: readonly string[]
  onSave: (value: string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return <SuggestInput label={label} value={draft ?? value} choices={textSuggestions(names)} onChange={setDraft}
    onPick={(next) => {
      if (next !== value) onSave(next)
      setDraft(null)
    }}
    onBlur={() => {
      const next = draft?.trim()
      if (next !== undefined && next !== value) onSave(next)
      setDraft(null)
    }} />
}

function ConditionCard({ effect, targets, bindings, sources, update, remove, entryFields, settings, mode, summary, arranged }: {
  effect: Effect
  targets: Targets
  bindings: BindingOptions
  sources: readonly string[]
  update: (change: (effect: Effect) => Effect) => void
  remove: () => void
  entryFields?: ReactNode
  settings?: NativeFieldSetting[]
  mode: SheetMode
  summary?: SummaryFields
  arranged?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const { kind } = effect
  const definition = coreConditions.conditions.find(({ id }) => id === conditionId(effect, conditionCatalogKey))
  const display = effectDisplayName(effect)
  const hasVariable = (definition?.label ?? effect.name).includes(' X')
  const coreTarget = conditionTargetKind(definition?.id)
  const targetKind = coreTarget || (effect.automation && !effect.automation.incoming && effect.automation.target !== 'all' ? effect.automation.target : undefined)
  const candidates = conditionTargets(targets, effect.automation, coreTarget)
  const affected = candidates.find(({ id }) => id === effect.target)?.affected
  const customOrder = !!settings?.length || arranged
  function targetChange(target: string) {
    update((item) => {
      const next = { ...item }
      if (target) next.target = target
      else delete next.target
      const label = candidates.find(({ id }) => id === target)?.label
      if (targetKind && hasVariable) {
        if (label) next.variable = label
        else delete next.variable
      }
      return next
    })
  }
  function edit() {
    if (effect.catalog) {
      if (!window.confirm('Unlink this entry from the condition library to edit it manually?')) return
      update((item) => {
        const manual = { ...item, name: effectDisplayName(item) }
        delete manual.catalog
        delete manual.variable
        delete manual.automation
        delete manual.startingMagnitude
        delete manual.ruleText
        return manual
      })
    }
    setEditing(!editing)
  }
  const views: FieldViews = {
    active: (label) => <Check label={`${label ?? 'Active'} · ${display}`} caption={label} checked={effect.active}
      onChange={(active) => update((item) => ({ ...item, active }))} />,
    name: (label) => !effect.catalog && (editing || (mode === 'build' && !!settings?.length)) && <label>{label ?? 'Name'}
      <input key={effect.name} defaultValue={effect.name} onBlur={(event) => {
        const name = event.target.value.trim()
        if (name && name !== effect.name) update((item) => ({ ...item, name }))
        else event.currentTarget.value = effect.name
      }} />
    </label>,
    source: (label) => effect.automatic ? <label>{label ?? 'Source'}<input disabled value={effect.source} /></label> :
      <SavedSuggestion label={label ?? 'Source'} value={effect.source} names={sources}
        onSave={(source) => update((item) => ({ ...item, source }))} />,
    variable: (label) => (hasVariable || targetKind) && (effect.automatic ? <label>{label ?? 'Variable X'}<input disabled value={effect.variable ?? ''} /></label> :
      targetKind ? <TargetField label={label ?? (hasVariable ? 'Variable X' : 'Affected Skills')} targets={candidates} value={effect.target ?? ''}
        empty={targetKind === 'skill' ? 'Choose a Skill' : 'Choose a Skill, Function, or Tag'} onChange={targetChange} /> :
        <SavedSuggestion label={label ?? 'Variable X'} value={effect.variable ?? ''}
          names={conditionBindingNames(definition?.id ?? '', bindings, sources)}
          onSave={(variable) => update((item) => ({ ...item, variable }))} />),
    affected: (label) => !!affected?.length && <p className="sheet-note">
      {label ?? 'Affected Skills'} · {alphabetical(affected, (name) => name).join(', ')}
    </p>,
    confirmation: (label) => effect.eligibility === 'table' && <Check
      label={label ?? 'Table confirms this condition applies'} caption={label ?? 'Table confirms this condition applies'}
      checked={effect.conditionConfirmed === true} onChange={(confirmed) => update((item) => {
        const next = { ...item }
        if (confirmed) next.conditionConfirmed = true
        else delete next.conditionConfirmed
        return next
      })} />,
    modifier: (label) => <>
      {!effect.catalog && !effect.automatic && <Check label={label ?? 'Apply Magnitude to Skill Total'}
        caption={label ?? `Apply Magnitude as a Skill Total ${kind === 'Bane' ? 'Penalty' : 'Modifier'}`}
        checked={effect.manualModifier ?? false} onChange={(manualModifier) => update((item) => ({ ...item, manualModifier }))} />}
      {effect.manualModifier && <TargetField label="Affected Skill or Tag" targets={targets} value={effect.target ?? ''}
        empty="All Skills" onChange={targetChange} />}
    </>,
    baseline: (label) => effect.static && <PlayNumber label={label ?? 'Static Magnitude'} value={effect.baseline} disabled={effect.automatic}
      onChange={(baseline) => update((item) => ({ ...item, baseline }))}
      onStep={(delta) => update((item) => ({ ...item, baseline: stepValue(item.baseline ?? 0, delta) }))} />,
    current: (label) => <PlayNumber label={label ?? 'Current Magnitude'} value={effect.current}
      onChange={(current) => update((item) => ({ ...item, current }))}
      onStep={(delta) => update((item) => ({ ...item, current: stepValue(item.current, delta) }))} />,
    keep: (label) => <Check label={label ?? 'Keep Current Magnitude'} caption={label ?? 'Keep Current Magnitude'}
      checked={effect.keepAfterScene === true || effect.noReset === true || effect.automation?.cleanup === 'manual'}
      disabled={effect.noReset || effect.automation?.cleanup === 'manual'} onChange={(keepAfterScene) => update((item) => ({ ...item, keepAfterScene }))} />,
  }
  const bindingNote = effect.automatic && targetKind && !effect.target && <p className="sheet-note">Choose a unique Skill or Tag for X in Build.</p>
  return (
    <fieldset className="tag-fields condition-card">
      <legend className="visually-hidden">{display}</legend>
      <div className={customOrder ? undefined : 'condition-row'}>
        {!customOrder && views.active?.()}
        <details className="sheet-item">
          <summary>{summaryText([['name', display], ['magnitude', `(${effect.current})`]], summary)}{effect.eligibility === 'inactive' && ' · Inactive'}</summary>
          <div className="sheet-fields">
            {(definition?.ruleText || effect.ruleText) && <p className="sheet-note">{definition?.ruleText || effect.ruleText}</p>}
            {effect.automation && <p className="sheet-note">Pack modifier · {effect.automation.incoming ? 'Incoming Magnitude' :
              effect.automation.basis === 'fixed' ? 'Fixed amount' : 'Magnitude based'}</p>}
            <NativeFields entryId={effect.id} section={kind === 'Bane' ? 'banes' : 'boons'} mode={mode} settings={settings} views={views}
              defaults={(draw) => <>
                {draw('name')}{draw('source')}{draw('variable')}{bindingNote}{draw('affected')}{draw('confirmation')}{draw('modifier')}
                <div className="sheet-grid play-grid">
                  {draw('baseline')}
                  <div className="sheet-fields">{draw('current')}{draw('keep')}</div>
                </div>
              </>} />
            {!!settings?.length && bindingNote}
            {entryFields}
            {!effect.automatic && <div className="inline-actions">
              <button className="secondary-button" type="button" onClick={edit}>{editing ? 'Done' : `Edit ${kind}`}</button>
              <button className="secondary-button" type="button" onClick={remove}>Remove {kind}</button>
            </div>}
          </div>
        </details>
      </div>
    </fieldset>
  )
}

function AddConditionPrompt({ id, targets, bindings, sources, kind, isStatic, onAdd, inBuild, catalog }: {
  id: string
  targets: Targets
  bindings: BindingOptions
  sources: readonly string[]
  kind: Effect['kind']
  isStatic: boolean
  onAdd: (effect: Effect) => void
  inBuild: boolean
  catalog: ConditionChoice[]
}) {
  const singular = `${isStatic ? 'Static ' : ''}${kind}`
  const options = catalog.filter(({ definition }) => definition.kind === kind)
  const [choice, setChoice] = useState('')
  const [name, setName] = useState('')
  const [variable, setVariable] = useState('')
  const [source, setSource] = useState('')
  const [magnitude, setMagnitude] = useState(1)
  const selected = options.find(({ key }) => key === choice)
  const definition = selected?.definition
  const parameter = definition?.label.includes(' X')
  const automation = definition?.automation
  const coreTarget = !selected?.pack ? conditionTargetKind(definition?.id) : undefined
  const targetKind = coreTarget || (automation && !automation.incoming && automation.target !== 'all' ? automation.target : undefined)
  const candidates = conditionTargets(targets, automation, coreTarget)

  function add(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    const label = definition?.label ?? name.trim()
    if (!label || !choice || !Number.isSafeInteger(magnitude) || magnitude < 1) return
    const target = targetKind ? candidates.find(({ id }) => id === variable) : undefined
    const binding = target?.label ?? variable.trim()
    if ((parameter && !binding) || (targetKind && !target)) return
    onAdd({
      id: crypto.randomUUID(), name: label, kind, source: source.trim(), static: isStatic,
      baseline: isStatic ? magnitude : null, current: magnitude, active: true,
      ...(selected && { catalog: { ...selected.pin, definitionId: selected.definition.id } }),
      ...(selected?.pack && definition?.ruleText && { ruleText: definition.ruleText }),
      ...(automation && { automation, ...(automation.basis === 'starting' && { startingMagnitude: magnitude }) }),
      ...(parameter && { variable: binding }), ...(target && { target: target.id }),
    })
  }

  const fields = <>
      <SuggestInput label={singular} value={choice} selectOnly placeholder={`Choose ${kind}`}
        choices={[...options.map(({ key, definition, pack }) => ({ value: key, label: definition.label, detail: pack })), { value: 'manual', label: 'Manual entry' }]}
        onChange={(value) => {
          setChoice(value)
          setVariable('')
        }} />
      {choice === 'manual' && <label>Name
        <input required={!inBuild} value={name} onChange={(event) => setName(event.target.value)} />
      </label>}
      {(parameter || targetKind) && (targetKind ? <TargetField label={parameter ? 'Variable X' : 'Affected Skills'} targets={candidates} value={variable}
        empty={targetKind === 'skill' ? 'Choose a Skill' : 'Choose a Skill, Function, or Tag'} onChange={setVariable} /> :
        <SuggestInput label="Variable X" required={!inBuild} value={variable} onChange={setVariable}
          choices={textSuggestions(conditionBindingNames(definition?.id ?? '', bindings, sources))} />)}
      <SuggestInput label="Source (optional)" value={source} choices={textSuggestions(sources)} onChange={setSource} />
      <PlayNumber live label="Starting Magnitude" value={magnitude} onChange={setMagnitude}
        onStep={(delta) => setMagnitude((value) => stepValue(value, delta))} />
      <button type={inBuild ? "button" : "submit"} onClick={inBuild ? () => add() : undefined} className="primary-button" disabled={!choice || (choice === 'manual' && !name.trim()) || magnitude < 1 || ((parameter || targetKind) && !variable.trim())}>
        Confirm Add {singular}
      </button>
  </>
  return inBuild ? <div id={id} role="group" aria-label={`Add ${singular}`} className="panel sheet-fields">{fields}</div> :
    <form id={id} aria-label={`Add ${singular}`} onSubmit={add} className="panel sheet-fields">{fields}</form>
}

function ConditionGroup({ state, edit, targets, bindings, sources, kind, isStatic, canAdd = true, inBuild, list, catalog }: {
  state: EntityPlay
  edit: EditEntity
  targets: Targets
  bindings: BindingOptions
  sources: readonly string[]
  kind: Effect['kind']
  isStatic: boolean
  canAdd?: boolean
  inBuild: boolean
  list: ListRender
  catalog: ConditionChoice[]
}) {
  const singular = `${isStatic ? 'Static ' : ''}${kind}`
  const effects = alphabetical(state.effects.filter((item) => item.kind === kind && item.static === isStatic && list.contains(item)), effectDisplayName)
  const [adding, setAdding] = useState(false)
  const promptId = useId()

  function update(id: string, change: (effect: Effect) => Effect) {
    edit((current) => ({ ...current, effects: current.effects.flatMap((effect) => {
      if (effect.id !== id) return [effect]
      const next = change(effect)
      return next.static || next.current > 0 ? [next] : []
    }) }))
  }

  return (
    <section className="sheet-group condition-group">
      <h3>{singular}s</h3>
      {(effects.length > 0 || canAdd) && <div className="sheet-fields">
        {effects.map((effect) => <ConditionCard key={effect.id} effect={effect} targets={targets} bindings={bindings} sources={sources} entryFields={list.entryFields(effect.id)}
          settings={list.nativeFields} arranged={list.arranged} summary={list.summaryFields?.(effect.id)} mode={inBuild ? 'build' : 'play'} update={(change) => update(effect.id, change)} remove={() =>
            edit((current) => ({ ...current, effects: current.effects.filter(({ id }) => id !== effect.id) }))
          } />)}
        {canAdd && <button type="button" className="secondary-button" aria-expanded={adding} aria-controls={adding ? promptId : undefined}
          onClick={() => setAdding(!adding)}>Add {singular}</button>}
        {canAdd && adding && <AddConditionPrompt id={promptId} inBuild={inBuild} catalog={catalog} targets={targets} bindings={bindings} sources={sources} kind={kind} isStatic={isStatic} onAdd={(effect) => {
          edit((current) => {
            const adjusted = applyIncomingModifiers(effect, current.effects)
            if (!adjusted.static && adjusted.current === 0) return current
            return { ...current, effects: [...current.effects, list.listKey ? { ...adjusted, layoutList: list.listKey } : adjusted] }
          })
          setAdding(false)
        }} />}
      </div>}
    </section>
  )
}

export function Conditions({ state, edit, targets, bindings, sources, showStaticAddButtons, kind, list, inBuild = false, catalog }: {
  state: EntityPlay; edit: EditEntity; targets: Targets; bindings: BindingOptions; sources: string[]
  showStaticAddButtons: boolean; kind: Effect['kind']; list: ListRender; inBuild?: boolean; catalog: ConditionChoice[]
}) {
  const shared = { inBuild, state, edit, targets, bindings, sources, kind, list, catalog }
  return <section className="panel sheet-fields condition-sections" aria-labelledby={list.headingId}>
    <h2 id={list.headingId}>{list.title}</h2>
    {list.fields}
    <ConditionGroup {...shared} isStatic canAdd={showStaticAddButtons} />
    <ConditionGroup {...shared} isStatic={false} />
  </section>
}

export function PlayCounters({ trackers, edit, entryFields, settings, summaryFields }: {
  trackers: SkillTracker[]; edit: EditEntity; entryFields?: (id: string) => ReactNode; settings?: NativeFieldSetting[]; summaryFields?: (id: string) => SummaryFields
}) {
  function update(id: string, change: (count: number) => number) {
    edit((current) => ({
      ...current,
      trackers: current.trackers.map((tracker) => tracker.id === id ? {
        ...tracker, count: Math.min(change(tracker.count), tracker.automatic ? tracker.resetTo ?? 10 : Number.MAX_SAFE_INTEGER),
      } : tracker),
    }))
  }

  return alphabetical(trackers, ({ name }) => name).map((tracker) => (
    <fieldset className="tag-fields sheet-fields" key={tracker.id}>
      <legend>{summaryText([['name', tracker.name]], summaryFields?.(tracker.id))}</legend>
      <NativeFields section="counters" entryId={tracker.id} mode="play" settings={settings} views={{
        name: (label) => label && <p className="sheet-note">{label} <strong>{tracker.name}</strong></p>,
        scope: (label) => <p className="sheet-note">{label ?? 'Reset Scope'} <strong>{tracker.scope}</strong></p>,
        reset: (label) => tracker.resetTo !== undefined && <p className="sheet-note">{label ?? 'Reset Value'} <strong>{tracker.resetTo}</strong></p>,
        count: (label) => <PlayNumber label={label ?? 'Count'} value={tracker.count} max={tracker.automatic ? tracker.resetTo : undefined}
          onChange={(count) => update(tracker.id, () => count)}
          onStep={(delta) => update(tracker.id, (count) => stepValue(count, delta))} />,
      }} defaults={(draw) => <>
        {tracker.skillName && <p className="sheet-note">{tracker.skillName} · {tracker.scope}{tracker.automatic && ` · Maximum ${tracker.resetTo}`}</p>}
        {draw('count')}
      </>} />
      {entryFields?.(tracker.id)}
    </fieldset>
  ))
}

export function ImprovementMark({ skill, state, edit, blocked = false }: {
  skill: SkillChoice
  state: EntityPlay
  edit: EditEntity
  blocked?: boolean
}) {
  const mark = state.improvement.find(({ skillId }) => skillId === skill.id)
  const label = blocked ? `${skill.name} has No Improvement` : mark?.status === 'resolved'
    ? `Improvement resolved for ${skill.name}` : `Mark ${skill.name} for Improvement`
  return (
    <Check label={label} checked={mark != null} disabled={blocked || mark?.status === 'resolved'}
      onChange={(marked) => edit((current) => {
        const improvement = current.improvement.filter(({ skillId }) => skillId !== skill.id)
        return { ...current, improvement: marked ? [...improvement, { skillId: skill.id, name: skill.name, status: 'pending' }] : improvement }
      })} />
  )
}
