import { frozenBoon } from '@mutts/core/library/passive-conditions'
import { CompelPanel } from './Compel'
import { reduceSources } from '../library/removal'
import { SheetIcon } from './SheetIcon'
import { SheetDialog } from './SheetDialog'
import { markUniversals, universalStatus } from '@mutts/core/library/universal-improvement'
import { zoneMagnitudeLabel } from '@mutts/core/library/environmental-magnitude'
import { ActionButton } from './ActionButton'
import { conditionTargets } from '../library/condition-targets'
import { priorityChoices, fulfillPriority } from '../library/priority'
import { conditionGroups } from '../library/condition-groups'
import { confirmAction } from './confirm-action'
import type { PackLock } from '@mutts/core/domain/sheet'
import { summaryText } from './sheet-display'
import type { SummaryFields } from './sheet-display'
import { NativeFields } from './NativeFields'
import type { FieldViews } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { SheetMode } from '@mutts/core/domain/sheet-layout'
import type { ListRender } from './SheetLayoutView'
import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import type { Effect, EntityPlay, SkillTracker } from '@mutts/core/domain/play'
import { conditionCatalogKey, conditionPin, coreConditions } from '../library/core'
import type { ConditionDefinition } from '@mutts/core/library/condition-reference'
import { bindFortune, fortuneTargets, conditionTargetKind } from '@mutts/core/library/automatic-play'
import type { skillTargets } from '@mutts/core/library/automatic-play'
import { applyIncomingModifiers, conditionId, isEffectActive } from '@mutts/core/library/skill-totals'
import { Check } from './Check'
import { PlayNumber, stepValue } from './PlayNumber'
import { alphabetical } from './alphabetical'
import { conditionBindingNames } from './binding-suggestions'
import type { BindingOptions } from './binding-suggestions'
import { SuggestInput, textSuggestions } from './SuggestInput'

export type EditEntity = (edit: (state: EntityPlay) => EntityPlay) => void
export interface SkillChoice { id: string; name: string }

type Targets = ReturnType<typeof skillTargets>

type ConditionChoice = { key: string; definition: ConditionDefinition; pin: PackLock }
export const conditionChoices: ConditionChoice[] = coreConditions.conditions.filter(({ label }) => label !== 'Z')
  .map(definition => ({ key: definition.id, definition, pin: conditionPin }))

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

function increasable(effect:Effect) {
  return !effect.id.startsWith('environment/') && !(effect.noReset && effect.baseline===0) &&
    Number.isSafeInteger(effect.current+1) && isEffectActive(effect.static && !effect.current ? {...effect,current:1} : effect)
}

function ConditionCard({ protectedSource, activate, effect, editing, setEditing, targets, bindings, sources, update, remove, entryFields, settings, mode, summary, arranged, grouped }: {
  protectedSource: boolean
  activate?: () => void
  effect: Effect
  editing: boolean
  setEditing: (value: boolean) => void
  targets: Targets
  bindings: BindingOptions
  sources: readonly string[]
  update: (change: (effect: Effect) => Effect) => void
  remove: () => void
  entryFields?: ReactNode
  settings?: NativeFieldSetting[]
  mode: SheetMode
  summary?: SummaryFields
  grouped?: boolean
  arranged?: boolean
}) {
  const details = useRef<HTMLDetailsElement>(null)
  const [draft, setDraft] = useState<Effect>()
  const nameInput = useRef<HTMLInputElement>(null)
  const { kind } = effect
  const sourceName = effect.source || 'Unspecified source'
  const definition = coreConditions.conditions.find(({ id }) => id === conditionId(effect, conditionCatalogKey))
  const display = effectDisplayName(effect)
  const hasVariable = (definition?.label ?? effect.name).includes(' X')
  const coreTarget = conditionTargetKind(definition?.id)
  const targetKind = coreTarget || (effect.automation && !effect.automation.incoming && effect.automation.target !== 'all' ? effect.automation.target : undefined)
  const candidates = conditionTargets(targets, effect.automation, coreTarget)
  const affected = candidates.find(({ id }) => id === effect.target)?.affected
  const sourceLabel = effect.source ? display + ' · ' + effect.source : display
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
  // Unlinking can move this source to a different group and remount its card.
  useEffect(() => {
    if (editing && !effect.catalog && details.current) {
      const group = details.current.closest<HTMLDetailsElement>('details.source-group')
      if (group) group.open = true
      details.current.open = true
      const target = nameInput.current ?? details.current.querySelector('summary')
      target?.focus({ preventScroll: true })
    }
  }, [editing, effect.catalog])

  async function edit() {
    if (effect.catalog) {
      if (!await confirmAction('Unlink condition', 'Unlink this entry from the condition library to edit it manually?')) return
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
    if (editing) details.current?.querySelector('summary')?.focus({ preventScroll: true })
    setEditing(!editing)
  }
  const views: FieldViews = {
    active: (label) => <Check label={`${label ?? 'Active'} · ${display}${grouped ? ' · ' + sourceName : ''}`} caption={label} checked={effect.active}
      onChange={activate ?? ((active) => update((item) => ({ ...item, active })))} />,
    name: (label) => !effect.catalog && (editing || (mode === 'build' && !!settings?.length)) && <label>{label ?? 'Name'}
      <input ref={nameInput} key={effect.name} defaultValue={effect.name} onBlur={(event) => {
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
    current: (label) => <PlayNumber label={label ?? 'Current Magnitude'} value={effect.current} disabled={!!effect.inactivated || !!activate && !effect.active}
      onChange={(current) => update((item) => ({ ...item, current }))}
      onStep={(delta) => update((item) => ({ ...item, current: stepValue(item.current, delta) }))} />,
    keep: (label) => <Check label={label ?? 'Keep Current Magnitude'} caption={label ?? 'Keep Current Magnitude'}
      checked={effect.keepAfterScene === true || effect.noReset === true || effect.automation?.cleanup === 'manual'}
      disabled={effect.noReset || effect.automation?.cleanup === 'manual'} onChange={(keepAfterScene) => update((item) => ({ ...item, keepAfterScene }))} />,
  }
  const bindingNote = effect.automatic && targetKind && !effect.target && <p className="sheet-note">Choose a unique Skill or Tag for X in Build.</p>
  return (
    <fieldset className="tag-fields condition-card" data-group-source>
      <legend className="visually-hidden">{grouped ? display + ' · ' + sourceName : display}</legend>
      <div className={customOrder ? undefined : 'condition-row'}>
        {!customOrder && views.active?.()}
        <div className="effect-entry">
          <details className="sheet-item" ref={details}>
            <summary className="source-summary">
              <span className="source-title"><strong>{summary ? summaryText([['name', sourceName], ['magnitude', String(effect.current)]], summary) : sourceName}</strong>
                <small>{effect.static ? 'Static · Baseline '+(effect.baseline??'—') : 'Temporary'} · {isEffectActive(effect) ? 'Active' :
                  effect.inactivated ? 'Inactivated · Locked' : activate && !effect.active ? 'Inactive · Locked' : effect.eligibility==='table' ? 'Confirm at Table' : 'Inactive'}</small></span>
            </summary>
            <div className="sheet-fields">
              <NativeFields entryId={effect.id} section={kind === 'Bane' ? 'banes' : 'boons'} mode={mode} settings={settings} views={views}
                defaults={(draw) => <>
                  <div className="sheet-grid play-grid effect-amounts">
                    {draw('current')}{draw('baseline')}
                  </div>
                  {draw('keep')}{draw('name')}{draw('source')}{draw('variable')}{bindingNote}
                  {draw('affected')}{draw('confirmation')}{draw('modifier')}
                </>} />
              {(definition?.ruleText || effect.ruleText) && <p className="sheet-note">{definition?.ruleText || effect.ruleText}</p>}
              {effect.automation && <p className="sheet-note">Modifier · {effect.automation.incoming ? 'Incoming Magnitude' :
                effect.automation.basis === 'fixed' ? 'Fixed amount' : 'Magnitude based'}</p>}
              {!!settings?.length && bindingNote}
              {entryFields}
              {!effect.automatic && (editing || effect.catalog) &&
                <div className="inline-actions"><button className="secondary-button" type="button" onClick={edit}>{editing ? 'Done' : 'Unlink'}</button></div>}
            </div>
          </details>
          {draft && <SheetDialog title="Edit Source" caption={display+' · '+kind} onClose={()=>setDraft(undefined)}>
            <form className="sheet-fields" onSubmit={event=>{
              event.preventDefault()
              event.stopPropagation()
              update(item=>({...item, current:draft.current,
                ...(!item.catalog && !item.automatic && {name:draft.name.trim() || item.name}),
                ...(!item.automatic && {source:draft.source.trim(), static:draft.static, baseline:draft.baseline}),
                ...(!activate && {active:draft.active})}))
              setDraft(undefined)
            }}>
              {!effect.automatic && !effect.catalog && <label>Name<input value={draft.name} required
                onChange={e=>setDraft({...draft,name:e.target.value})}/></label>}
              <label>Source<input disabled={!!effect.automatic} value={draft.source}
                onChange={e=>setDraft({...draft,source:e.target.value})}/></label>
              <PlayNumber label="Magnitude" value={draft.current} disabled={!!effect.inactivated || !!activate && !effect.active}
                onStep={n=>setDraft({...draft,current:stepValue(draft.current,n)})}
                onChange={current=>setDraft({...draft,current})}/>
              <label>Duration<select disabled={!!effect.automatic} value={draft.static?'static':'temporary'}
                onChange={e=>setDraft({...draft,static:e.target.value==='static',baseline:e.target.value==='static'?draft.current:null})}>
                <option value="temporary">Temporary</option><option value="static">Static</option>
              </select></label>
              {draft.static && <PlayNumber label="Static Magnitude" value={draft.baseline} disabled={!!effect.automatic}
                onStep={n=>setDraft({...draft,baseline:stepValue(draft.baseline??0,n)})}
                onChange={baseline=>setDraft({...draft,baseline})}/>}
              <Check label="Enabled" caption="Enabled" checked={draft.active} disabled={!!activate}
                onChange={active=>setDraft({...draft,active})}/>
              <div className="condition-actions">
                <button type="button" className="secondary-button" onClick={()=>setDraft(undefined)}>Cancel</button>
                <button className="primary-button" type="submit">Save Changes</button>
              </div>
            </form>
          </SheetDialog>}
          <div className="source-steps">
            <button type="button" className="secondary-button" disabled={!isEffectActive(effect)||protectedSource}
              aria-label={'Decrease source · '+sourceLabel} onClick={()=>update(item=>({...item,current:stepValue(item.current,-1)}))}>−</button>
            <strong className="source-magnitude"><span className="visually-hidden">Magnitude </span>{effect.current}</strong>
            <button type="button" className="secondary-button" disabled={!increasable(effect)}
              aria-label={'Increase source · '+sourceLabel} onClick={()=>update(item=>({...item,current:stepValue(item.current,1)}))}>+</button>
          </div>
          {!effect.automatic && <div className="effect-header-actions">
            <ActionButton icon="Build" label={'Edit Source · '+sourceLabel} onClick={()=>setDraft(effect)}/>
            <ActionButton icon="Trash" label={`Remove ${kind} · ${sourceLabel}`} onClick={async () => {
              if (await confirmAction('Remove ' + kind, `Remove ${display}${effect.source ? ' from ' + effect.source : ''}?`)) remove()
            }} />
          </div>}
        </div>
      </div>
    </fieldset>
  )
}

const bindingLabels: Record<string, string> = {
  'condition.bane.compel-x': 'Compulsion',
  'condition.bane.controlled-by-x': 'Controller',
  'condition.bane.erase-x': 'Affected Boon',
  'condition.bane.inactivate-x': 'Affected Boon',
  'condition.bane.recurring-x': 'Damage Tag',
  'condition.bane.amplify-x': 'Damage or Bane Tag',
  'condition.boon.reduce-x': 'Damage or Bane Tag',
  'condition.bane.reduce-x': 'Boon Tag',
  'condition.boon.amplify-x': 'Boon Tag',
  'condition.bane.amplify-remove-x': 'Affected Boon',
  'condition.boon.reduce-remove-x': 'Affected Boon',
  'condition.boon.amplify-remove-x': 'Affected Bane',
  'condition.bane.reduce-remove-x': 'Affected Bane',
}

function AddConditionPrompt({ effects, id, targets, bindings, sources, kind, onAdd, onCancel, catalog }: {
  effects: Effect[]
  id: string
  targets: Targets
  bindings: BindingOptions
  sources: readonly string[]
  kind: Effect['kind']
  onAdd: (effect: Effect) => void
  onCancel: () => void
  catalog: ConditionChoice[]
}) {
  const [isStatic, setStatic] = useState(false)
  const options = catalog.filter(({ definition }) => definition.kind === kind)
  const [choice, setChoice] = useState('')
  const [name, setName] = useState('')
  const [variable, setVariable] = useState('')
  const [source, setSource] = useState('')
  const [amount,setAmount]=useState(1)
  const [degrees,setDegrees]=useState(false)
  const magnitude=degrees?Math.ceil(amount/5):amount
  const [picking, setPicking] = useState(true)
  const [query, setQuery] = useState('')
  const search = query.trim().toLocaleLowerCase()
  const matches = alphabetical([
    ...options.map(({ key, definition }) => ({ value: key, label: definition.label, rule: definition.ruleText })),
    { value: 'manual', label: 'Custom ' + kind + ' (Z)', rule: '' },
  ].filter(row => (row.label + ' ' + row.rule).toLocaleLowerCase().includes(search)), row => row.label)
  const [attempted, setAttempted] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const selected = options.find(({ key }) => key === choice)
  const definition = selected?.definition
  const parameter = definition?.label.includes(' X')
  const automation = definition?.automation
  const coreTarget = conditionTargetKind(definition?.id)
  const targetKind = coreTarget || (automation && !automation.incoming && automation.target !== 'all' ? automation.target : undefined)
  const candidates = conditionTargets(targets, automation, coreTarget)

  const bindingLabel = bindingLabels[definition?.id ?? ''] ?? 'Variable X'
  const missingDetail = choice === 'manual' && !name.trim() ? 'Enter a name.' :
    targetKind && !variable ? (candidates.length ? 'Choose a target from the list.' : 'This sheet has no eligible targets.') :
    parameter && !variable.trim() ? `Enter a value for ${bindingLabel}.` : ''

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (picking || !choice || frozen) return
    setAttempted(true)
    if (missingDetail) {
      form.current?.querySelector<HTMLInputElement>('.condition-detail input')?.focus()
      return
    }
    const label = definition?.label ?? name.trim()
    if (!label || !choice || !Number.isSafeInteger(magnitude) || magnitude < 1) return
    const target = targetKind ? candidates.find(({ id }) => id === variable) : undefined
    const binding = target?.label ?? variable.trim()
    if ((parameter && !binding) || (targetKind && !target)) return
    onAdd({...draft(label,binding,target?.id),id:crypto.randomUUID()})
  }

  function draft(label:string,binding:string,target?:string):Effect {
    return {
      id: 'preview', name: label, kind, source: source.trim(), static: isStatic,
      baseline: isStatic ? magnitude : null, current: magnitude, active: true,
      ...(selected && { catalog: { ...selected.pin, definitionId: selected.definition.id } }),
      ...(automation && { automation, ...(automation.basis === 'starting' && { startingMagnitude: magnitude }) }),
      ...(parameter && { variable: binding }), ...(target && { target }),
    }
  }

  useEffect(() => {
    if (picking && !matchMedia('(pointer: coarse)').matches) {
      form.current?.querySelector<HTMLInputElement>('.condition-picker input')?.focus()
    } else if (!picking && !matchMedia('(pointer: coarse)').matches) {
      form.current?.querySelector<HTMLInputElement>('.condition-detail input, .condition-amount input')?.focus()
    }
  }, [picking])

  function choose(key: string) {
    if (key !== choice) setVariable('')
    setChoice(key)
    setPicking(false)
    setAttempted(false)
  }

  const subject=targetKind?candidates.find(t=>t.id===variable):undefined
  const example=draft(definition?.label??name.trim(),subject?.label??variable.trim(),subject?.id)
  const applied=applyIncomingModifiers(example,effects)
  const group=conditionGroups([...effects,applied]).find(g=>g.entries.includes(applied))
  const before=conditionGroups(effects).find(g=>g.key===group?.key)
  const rule = definition?.ruleText ?? ''
  const title = definition?.label ?? 'Custom ' + kind + ' (Z)'
  const frozen = frozenBoon(example,effects)
  const valid = !frozen && !missingDetail && Number.isSafeInteger(magnitude) && magnitude > 0
  const applying = !picking && !!choice
  return <form data-update-pending ref={form} id={id} aria-label={`Add ${kind}`} onSubmit={add} className="condition-form sheet-fields">
    {picking ? <div className="condition-picker">
      <SuggestInput label={`Search ${kind}s`} value={query} preFiltered browse placeholder={`Search ${kind}s`}
        noResults={`No matching ${kind}s`} choices={matches} onChange={setQuery} onPick={choose} />
    </div> : choice && <>
      <div className="condition-selected"><h3>{title}</h3>
        <button type="button" className="text-button" onClick={() => setPicking(true)}>Change</button></div>
      {rule && <details className="application-detail"><summary>Description</summary><p className="condition-rule">{rule}</p></details>}
      {(choice === 'manual' || parameter || targetKind) && <div className="condition-detail">
        {choice === 'manual' ? <label>Name<input value={name} placeholder={`Custom ${kind} name`} onChange={event => setName(event.target.value)} /></label> :
          targetKind ? <TargetField label={targetKind === 'skill' ? 'Affected Skill' : 'Affected Skill, Function, or Tag'} targets={candidates}
            value={variable} empty={targetKind === 'skill' ? 'Choose a Skill' : 'Choose a Skill, Function, or Tag'} onChange={setVariable} /> :
          <SuggestInput label={bindingLabel} value={variable} onChange={setVariable}
            placeholder={definition?.id === 'condition.bane.compel-x' ? 'Guard the gate' : undefined}
            choices={textSuggestions(conditionBindingNames(definition?.id ?? '', bindings, sources))} />}
        {attempted && missingDetail && <small role="alert">{missingDetail}</small>}
      </div>}
      <div className="condition-amount">
        <div className="condition-method">{['Magnitude','Final DoS'].map((label,i)=>
          <button type="button" className="secondary-button" key={label} aria-pressed={degrees===!!i} onClick={()=>setDegrees(!!i)}>{label}</button>)}</div>
        <input aria-label={degrees?'Final DoS':'Starting Magnitude'} type="number" inputMode="numeric" min={1} step={1} required
          value={amount || ''} onChange={event=>setAmount(event.target.valueAsNumber || 0)}/>
        {degrees && amount > 0 && <small>→ Magnitude {magnitude}</small>}
      </div>
      <details className="application-detail"><summary>Application Details</summary><div className="condition-values">
        <SuggestInput label="Source (optional)" placeholder="Choose or Enter a Source" value={source}
          choices={textSuggestions([...sources,...effects.map(e=>e.source)])} onChange={setSource} />
        <label>Duration<select value={isStatic?'static':'temporary'} onChange={event=>setStatic(event.target.value==='static')}>
          <option value="temporary">Temporary</option><option value="static">Static</option>
        </select></label>
      </div></details>
      {frozen && <p role="status">This Boon is inactivated. Its Magnitude is frozen.</p>}
      <details className="condition-outlook">
        <summary><span>Effective Magnitude<small>{valid ? (before?.entries.length??0)+' existing · 1 new' : 'Complete the Application'}</small></span>
          <strong aria-live="polite">{valid ? (before?.magnitude??0)+' → '+(group?.magnitude??0) : '—'}</strong></summary>
        {valid && group?.entries.map(item=><div key={item.id}>
          <span>{item.source || (item===applied?'New source':'Unspecified source')} · {item.static?'Static':'Temporary'}{!isEffectActive(item)&&' · Inactive'}</span>
          <b>{item===applied && magnitude!==item.current && magnitude+' → '}{item.current}</b></div>)}
      </details>
      {valid && isStatic && <small>Static Baseline for This Source · {applied.baseline}</small>}
    </>}
    <div className="condition-actions">
      <button type="button" className="secondary-button" onClick={onCancel}>Cancel</button>
      {applying && <button type="submit" disabled={frozen} className="primary-button">Apply {missingDetail ? title : effectDisplayName(example)}</button>}
    </div>
  </form>
}

export function Conditions({ disableAP, onSpendDisable, recipient, activations, protectedIds, canAdd, state, edit, targets, bindings, sources, kind, list, catalog }: {
  disableAP: {id:string; label:string}[]
  onSpendDisable: (key:string,pool:string)=>void
  recipient: string
  activations?: Map<string, () => void>
  state: EntityPlay; edit: EditEntity; targets: Targets; bindings: BindingOptions; sources: string[]
  protectedIds: Set<string>
  kind: Effect['kind']; list: ListRender; catalog: ConditionChoice[]; canAdd: boolean
}) {
  const [adding, setAdding] = useState(false)
  const [pools,setPools]=useState<Record<string,string>>({})
  const [chooseSource, setChooseSource] = useState<string>()
  const [editedSources, setEditedSources] = useState<string[]>([])
  function editSource(id: string, value: boolean) {
    setEditedSources(ids => value ? [...ids, id] : ids.filter(source => source !== id))
  }
  const promptId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  function closePrompt() {
    setAdding(false)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  const groups = alphabetical(conditionGroups(state.effects.filter(effect => effect.kind === kind)), group => group.name)
  function update(id: string, change: (effect: Effect) => Effect) {
    edit(current => {
      const source = current.effects.find(effect => effect.id === id)
      if (!source) return current
      const next = change(source)
      // Unknown prerequisites are confirmed once for every effect of the same owner.
      if (source.inactivated && source.current !== next.current) throw new Error('This Boon is inactivated. Its Magnitude is frozen.')
      const ownerPrefix = source.automatic && source.conditionConfirmed !== next.conditionConfirmed
        ? id.slice(0, id.indexOf('/') + 1) : undefined
      return { ...current, effects: current.effects.flatMap(effect => {
        if (effect.id === id) return next.static || next.current > 0 ? [next] : []
        if (!ownerPrefix || !effect.automatic || !effect.id.startsWith(ownerPrefix) || effect.eligibility !== 'table') return [effect]
        const sibling = { ...effect }
        if (next.conditionConfirmed) sibling.conditionConfirmed = true
        else delete sibling.conditionConfirmed
        return [sibling]
      }) }
    })
  }
  const groupsShown = groups.filter(group => group.entries.some(list.contains))
  return <section className="panel sheet-fields condition-sections" data-kind={kind} aria-labelledby={list.headingId}>
    <header className="condition-head"><h2 id={list.headingId}>{list.title}</h2>
      {canAdd && !adding && <button type="button" ref={trigger} className="secondary-button"
        onClick={() => setAdding(true)}><span aria-hidden="true">+ </span>Apply {kind}</button>}</header>
    {state.effects.filter(e=>e.kind===kind && e.needsTarget && list.contains(e)).map(e=>
      <label key={e.id}>{effectDisplayName(e)} · {e.source}
        <select value="" onChange={event=>{
          const id=event.target.value
          if(id)update(e.id,source=>bindFortune(source,targets,id))
        }}>
          <option value="">Choose a Skill or Tag…</option>
          {fortuneTargets(e,targets).map(t=><option key={t.id} value={t.id}>{t.label} · {t.category??t.detail}</option>)}
        </select>
      </label>)}
    {canAdd && adding && <SheetDialog caption={recipient} emblem={kind} title={'Apply '+kind} onClose={closePrompt}><AddConditionPrompt effects={state.effects} onCancel={closePrompt} id={promptId} catalog={catalog} targets={targets}
      bindings={bindings} sources={sources} kind={kind} onAdd={effect => {
        edit(current => {
          if (frozenBoon(effect,current.effects)) throw new Error('This Boon is inactivated. Its Magnitude is frozen.')
          const adjusted = applyIncomingModifiers(effect, current.effects)
          return !adjusted.static && adjusted.current === 0 ? current : { ...current, effects: [...current.effects, adjusted] }
        })
        closePrompt()
      }} /></SheetDialog>}
    {canAdd && kind === 'Bane' && priorityChoices(state.effects).map(({ id, choices }) =>
      id.endsWith('compel-x')?<CompelPanel key={id} state={state} edit={edit} protectedIds={protectedIds}/>:
      <div className="training-cost" key={id}>
        <b>Controlled by · {choices.length > 1 ? 'Choose Priority' : 'Priority'}</b>
        <div className="inline-actions">{choices.map(choice =>
          <button type="button" className="secondary-button" key={choice.key} onClick={async () => {
            const reason = 'Acted on this controller’s orders?'
            if (await confirmAction(choice.name, reason + ' Reduce all active sources of this Bane by 1.'))
              edit(current => ({ ...current, effects: fulfillPriority(current.effects, choice.key, protectedIds) }))
          }}>{choice.name} · {choice.magnitude}</button>)}</div>
      </div>)}
    {groupsShown.length === 0 && <p className="sheet-note">{groups.length ? 'No matching ' : 'No '}{kind.toLowerCase()} sources.</p>}
    {groupsShown.map(group => {
      const grouped = group.entries.length > 1
      const entries = alphabetical(group.entries.filter(list.contains), item=>item.source)
      const rows = entries.map(effect => effect.id.startsWith('environment/') ? <div className="zone-line" key={effect.id}><b>{effectDisplayName(effect)}</b><small>{effect.source} · Environmental{!effect.current && ' · Suppressed'}</small><strong>{zoneMagnitudeLabel(effect)}</strong></div> : <ConditionCard protectedSource={protectedIds.has(effect.id)} activate={activations?.get(effect.id)} key={effect.id} grouped={grouped} effect={effect}
        editing={editedSources.includes(effect.id)} setEditing={value => editSource(effect.id, value)}
        targets={targets} bindings={bindings} sources={sources} mode="play"
        update={change => update(effect.id, change)} remove={() => {
          editSource(effect.id, false)
          edit(current => ({ ...current, effects: current.effects.filter(item => item.id !== effect.id) }))
        }} />)
      if(!canAdd)return <details className="effect-group" key={group.key} id={'effect-'+group.entries[0].id}>
        <summary className="source-group-head"><SheetIcon name={kind}/><strong>{group.name}</strong> · {group.magnitude}</summary>
        {entries.map(e=><p key={e.id}>{e.source} · {e.current} · {isEffectActive(e)?'Active':'Inactive'}{e.ruleText && ' · '+e.ruleText}</p>)}
      </details>
      const active = group.entries.filter(isEffectActive)
      const canReduce=active.some(e=>!e.id.startsWith('environment/')&&!protectedIds.has(e.id))
      const choices=alphabetical(group.entries.filter(increasable),item=>item.source)
      function increase(id:string){
        update(id,item=>increasable(item)?{...item,current:item.current+1}:item)
        setChooseSource(undefined)
      }
      return <div className="effect-group" key={group.key} id={'effect-'+group.entries[0].id}>
        <details className="source-group">
          <summary className="source-group-head">
            <SheetIcon name={kind}/>
            <span><strong>{group.name}</strong><small>{group.entries.length} {group.entries.length===1?'source':'sources'} · {active.length} active</small></span>
          </summary>
          {rows}
          {canReduce && entries[0].catalog?.definitionId==='condition.bane.disable-x' &&
            <div>
              {disableAP.length>1 && <label>Pay With
                <select value={pools[group.key]??disableAP[0].id}
                  onChange={e=>setPools({...pools,[group.key]:e.target.value})}>
                  {disableAP.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>}
              <button type="button" className="secondary-button" disabled={!disableAP.length}
                onClick={()=>onSpendDisable(group.key,(disableAP.length>1 && pools[group.key]) || disableAP[0].id)}>Spend 1 AP to Reduce</button>
            </div>}
        </details>
        <div className="group-strength">
          <button type="button" className="secondary-button" disabled={!canReduce}
            title="Reduce each eligible source by 1" aria-label={'Decrease '+group.name}
            onClick={()=>edit(current=>({...current,effects:reduceSources(current.effects,group.key,1,protectedIds)}))}>−</button>
          <strong>{group.magnitude}</strong>
          <button type="button" className="secondary-button" disabled={!choices.length}
            aria-label={'Increase '+group.name} onClick={()=>choices.length===1?increase(choices[0].id):setChooseSource(group.key)}>+</button>
          <small>Effective Magnitude</small>
        </div>
        {chooseSource===group.key && <SheetDialog title={'Increase '+group.name} caption={recipient} onClose={()=>setChooseSource(undefined)}>
          <div className="pending-list">{choices.map(item=><button key={item.id} type="button" onClick={()=>increase(item.id)}>
            <span>{item.source||'Unspecified source'}<small>{item.static?'Static · Baseline '+item.baseline:'Temporary'}</small></span>
            <strong>{item.current} → {item.current+1}</strong>
          </button>)}</div>
        </SheetDialog>}
      </div>
    })}
  </section>
}

export function PlayCounters({ trackers, edit, compact = false, readOnly }: { readOnly?:boolean; trackers: SkillTracker[]; edit: EditEntity; compact?: boolean }) {
  function update(id: string, change: (count: number) => number) {
    edit((current) => ({
      ...current,
      trackers: current.trackers.map((tracker) => tracker.id === id ? {
        ...tracker, count: Math.min(change(tracker.count), tracker.resetTo ?? Number.MAX_SAFE_INTEGER),
      } : tracker),
    }))
  }

  return alphabetical(trackers, ({ name }) => name).map((tracker) => (
    readOnly ? <small key={tracker.id}>{tracker.name} · Max {tracker.resetTo}</small> : compact ? <div role="group" aria-label={tracker.name} className="compact-counter" key={tracker.id}>
      <PlayNumber label={tracker.name} value={tracker.count} max={tracker.resetTo}
        onChange={count => update(tracker.id, () => count)} onStep={delta => update(tracker.id, count => stepValue(count, delta))} />
      <small>{tracker.scope} · Max {tracker.resetTo}</small>
    </div> : <fieldset className="tag-fields sheet-fields" key={tracker.id}>
      <legend>{tracker.name}</legend>
      <p className="sheet-note">{tracker.skillName} · {tracker.scope} · Maximum {tracker.resetTo}</p>
      <PlayNumber label="Count" value={tracker.count} max={tracker.resetTo}
        onChange={(count) => update(tracker.id, () => count)}
        onStep={(delta) => update(tracker.id, (count) => stepValue(count, delta))} />
    </fieldset>
  ))
}

export function ImprovementMark({ skill, state, edit, blocked = false, buildRow = false }: {
  buildRow?: boolean
  skill: SkillChoice & { function?: string }
  state: EntityPlay
  edit: EditEntity
  blocked?: boolean
}) {
  if (skill.function === 'Passive') return null
  const universal = !skill.function && (skill.id === 'health' || skill.id === 'stamina')
  const status = universal ? universalStatus(state.improvement) : state.improvement.find(mark => mark.skillId === skill.id)?.status
  const label = blocked ? `${skill.name} has No Improvement` : status === 'resolved'
    ? `Improvement resolved for ${skill.name}` : `Mark ${skill.name} for Improvement`
  return (
    <Check label={buildRow ? label+' in Build' : label} checked={status != null} disabled={blocked || status === 'resolved'}
      onChange={(marked) => edit((current) => {
        if (universal) return { ...current, improvement: markUniversals(current.improvement, marked) }
        const improvement = current.improvement.filter(({ skillId }) => skillId !== skill.id)
        return { ...current, improvement: marked ? [...improvement, { skillId: skill.id, name: skill.name, status: 'pending' }] : improvement }
      })} />
  )
}
