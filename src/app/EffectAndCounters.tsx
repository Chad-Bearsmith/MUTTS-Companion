import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import type { Effect, EntityPlay, SkillTracker } from '../domain/play'
import { conditionCatalogKey, conditionPin, coreConditions } from '../library/core'
import { conditionId } from '../library/skill-totals'
import { PlayNumber, stepValue } from './PlayNumber'

export type EditEntity = (edit: (state: EntityPlay) => EntityPlay) => void
export interface SkillChoice { id: string; name: string }

function ConditionGroup({ state, edit, targets, kind, isStatic }: {
  state: EntityPlay
  edit: EditEntity
  targets: SkillChoice[]
  kind: Effect['kind']
  isStatic: boolean
}) {
  const title = `${isStatic ? 'Static ' : ''}${kind}s`
  const options = coreConditions.conditions.filter((item) => item.kind === kind && item.label !== 'Z')
  const effects = state.effects.filter((item) => item.kind === kind && item.static === isStatic)
  const [choice, setChoice] = useState('')
  const [name, setName] = useState('')
  const [magnitude, setMagnitude] = useState(1)

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const definition = options.find(({ id }) => id === choice)
    const label = definition?.label ?? name.trim()
    if (!label || !choice || !Number.isSafeInteger(magnitude) || magnitude < 1) return
    const effect: Effect = {
      id: crypto.randomUUID(), name: label, kind, source: '', static: isStatic,
      baseline: isStatic ? magnitude : null, current: magnitude, active: true,
      ...(definition ? { catalog: { ...conditionPin, definitionId: definition.id } } : {}),
    }
    edit((current) => ({ ...current, effects: [...current.effects, effect] }))
    setName('')
    setChoice('')
    setMagnitude(1)
  }

  function update(id: string, change: (effect: Effect) => Effect) {
    edit((current) => ({ ...current, effects: current.effects.flatMap((effect) => {
      if (effect.id !== id) return [effect]
      const next = change(effect)
      return next.static || next.current > 0 ? [next] : []
    }) }))
  }

  return (
    <details className="sheet-item play-details">
      <summary>{title}{effects.length > 0 && ` (${effects.length})`}</summary>
      <div className="sheet-fields">
        <form onSubmit={add} className="sheet-fields">
          <label>{isStatic ? 'Static ' : ''}{kind}
            <select required value={choice} onChange={(event) => setChoice(event.target.value)}>
              <option value="">Choose {kind}</option>
              {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              <option value="manual">Manual entry</option>
            </select>
          </label>
          {choice === 'manual' && <label>{kind} name
            <input required value={name} onChange={(event) => setName(event.target.value)} />
          </label>}
          <label>Starting Magnitude
            <input type="number" min={1} max={Number.MAX_SAFE_INTEGER} required value={magnitude || ''}
              onChange={(event) => setMagnitude(event.target.valueAsNumber || 0)} />
          </label>
          <div><button className="secondary-button" disabled={!choice}>Add {isStatic ? 'Static ' : ''}{kind}</button></div>
        </form>
        {effects.map((effect) => {
          const definition = options.find(({ id }) => id === conditionId(effect, conditionCatalogKey))
          const targeted = definition?.id === 'condition.bane.hinder-x' || definition?.id === 'condition.boon.boost-x'
          return (
            <fieldset className="tag-fields sheet-fields" key={effect.id}>
              <legend>{effect.name}</legend>
              {definition && <p className="sheet-note">{definition.ruleText}</p>}
              {effect.catalog ? <div><button className="text-button" type="button" onClick={() => {
                if (!window.confirm('Unlink this entry from the condition library to edit it manually?')) return
                update(effect.id, (item) => {
                  const manual = { ...item }
                  delete manual.catalog
                  return manual
                })
              }}>Edit {kind}</button></div> : <label>{kind} name
                <input key={effect.name} defaultValue={effect.name} onBlur={(event) => {
                  const name = event.target.value.trim()
                  if (name && name !== effect.name) update(effect.id, (item) => ({ ...item, name }))
                  else event.currentTarget.value = effect.name
                }} />
              </label>}
              <label>Source
                <input key={effect.source} defaultValue={effect.source} onBlur={(event) => {
                  const source = event.target.value
                  if (source !== effect.source) update(effect.id, (item) => ({ ...item, source }))
                }} />
              </label>
              {!effect.catalog && <label className="play-check">
                <input type="checkbox" checked={effect.manualModifier ?? false}
                  onChange={(event) => {
                    const manualModifier = event.target.checked
                    update(effect.id, (item) => ({ ...item, manualModifier }))
                  }} /> Apply Magnitude as a Skill Total {kind === 'Bane' ? 'Penalty' : 'Modifier'}
              </label>}
              {(targeted || effect.manualModifier) && <label>Affected Skill or Tag
                <select value={effect.target ?? ''} onChange={(event) => {
                  const target = event.target.value
                  update(effect.id, (item) => {
                    const next = { ...item }
                    if (target) next.target = target
                    else delete next.target
                    return next
                  })
                }}>
                  <option value="">{targeted ? 'Choose a Skill or Tag' : 'All Skills'}</option>
                  {effect.target && !targets.some(({ id }) => id === effect.target) &&
                    <option value={effect.target} disabled>Saved target unavailable</option>}
                  {targets.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>}
              <div className="sheet-grid play-grid">
                {effect.static && <PlayNumber label="Baseline Magnitude" value={effect.baseline} onChange={(baseline) =>
                  update(effect.id, (item) => ({ ...item, baseline }))} />}
                <PlayNumber label="Current Magnitude" value={effect.current}
                  onChange={(current) => update(effect.id, (item) => ({ ...item, current: current ?? 0 }))}
                  onStep={(delta) => update(effect.id, (item) => ({ ...item, current: stepValue(item.current, delta) }))} />
              </div>
              <label className="play-check">
                <input type="checkbox" checked={effect.active} onChange={(event) => {
                  const active = event.target.checked
                  update(effect.id, (item) => ({ ...item, active }))
                }} /> Active
              </label>
              <label className="play-check">
                <input type="checkbox" checked={effect.keepAfterScene ?? false} onChange={(event) => {
                  const keepAfterScene = event.target.checked
                  update(effect.id, (item) => ({ ...item, keepAfterScene }))
                }} /> Keep current Magnitude after scene or combat
              </label>
              <div><button type="button" className="text-button" onClick={() =>
                edit((current) => ({ ...current, effects: current.effects.filter(({ id }) => id !== effect.id) }))
              }>Remove {kind}</button></div>
            </fieldset>
          )
        })}
      </div>
    </details>
  )
}

export function Conditions({ state, edit, targets }: { state: EntityPlay; edit: EditEntity; targets: SkillChoice[] }) {
  return (
    <>
      <ConditionGroup state={state} edit={edit} targets={targets} kind="Bane" isStatic />
      <ConditionGroup state={state} edit={edit} targets={targets} kind="Boon" isStatic />
      <ConditionGroup state={state} edit={edit} targets={targets} kind="Bane" isStatic={false} />
      <ConditionGroup state={state} edit={edit} targets={targets} kind="Boon" isStatic={false} />
    </>
  )
}

export function PlayCounters({ trackers, edit }: { trackers: SkillTracker[]; edit: EditEntity }) {
  function update(id: string, change: (count: number) => number) {
    edit((current) => ({
      ...current,
      trackers: current.trackers.map((tracker) => tracker.id === id ? { ...tracker, count: change(tracker.count) } : tracker),
    }))
  }

  return trackers.map((tracker) => (
    <fieldset className="tag-fields sheet-fields" key={tracker.id}>
      <legend>{tracker.name}</legend>
      {tracker.skillName && <p className="sheet-note">{tracker.skillName} · {tracker.scope}</p>}
      <PlayNumber label="Count" value={tracker.count}
        onChange={(count) => update(tracker.id, () => count ?? 0)}
        onStep={(delta) => update(tracker.id, (count) => stepValue(count, delta))} />
    </fieldset>
  ))
}

export function ImprovementMark({ skill, state, edit, blocked = false }: {
  skill: SkillChoice
  state: EntityPlay
  edit: EditEntity
  blocked?: boolean
}) {
  const id = useId()
  const mark = state.improvement.find(({ skillId }) => skillId === skill.id)
  return (
    <label className="play-check" htmlFor={id}>
      <input id={id} type="checkbox" aria-label={`Mark ${skill.name} for Improvement`}
        checked={mark?.status === 'pending'} disabled={blocked || mark?.status === 'resolved'}
        onChange={(event) => {
          const marked = event.target.checked
          edit((current) => {
            const improvement = current.improvement.filter(({ skillId }) => skillId !== skill.id)
            return { ...current, improvement: marked ? [...improvement, { skillId: skill.id, name: skill.name, status: 'pending' }] : improvement }
          })
        }} /> {blocked ? 'No Improvement' : mark?.status === 'resolved' ? 'Improvement resolved' : 'Improvement'}
    </label>
  )
}
