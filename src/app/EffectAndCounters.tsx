import { useState } from 'react'
import type { FormEvent } from 'react'
import { resetScopes } from '../domain/play'
import type { Effect, EntityPlay } from '../domain/play'
import { PlayNumber, stepValue } from './PlayNumber'

type EditEntity = (edit: (state: EntityPlay) => EntityPlay) => void
export interface SkillChoice { id: string; name: string }

export function Effects({ state, edit }: { state: EntityPlay; edit: EditEntity }) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<Effect['kind']>('Bane')
  const [isStatic, setStatic] = useState(false)

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    const effect: Effect = {
      id: crypto.randomUUID(), name: name.trim(), kind, source: '', static: isStatic,
      baseline: isStatic ? 0 : null, current: 0, active: true,
    }
    edit((current) => ({ ...current, effects: [...current.effects, effect] }))
    setName('')
  }

  function update(id: string, change: (effect: Effect) => Effect) {
    edit((current) => ({ ...current, effects: current.effects.map((effect) => effect.id === id ? change(effect) : effect) }))
  }

  return (
    <details className="sheet-item play-details">
      <summary>Effects ({state.effects.length})</summary>
      <div className="sheet-fields">
        <form onSubmit={add} className="sheet-fields">
          <div className="sheet-grid play-grid">
            <label>Effect name<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label>Effect type
              <select value={kind} onChange={(event) => setKind(event.target.value === 'Boon' ? 'Boon' : 'Bane')}>
                <option>Bane</option><option>Boon</option>
              </select>
            </label>
          </div>
          <label className="play-check"><input type="checkbox" checked={isStatic} onChange={(event) => setStatic(event.target.checked)} /> Static effect</label>
          <button className="secondary-button">Add effect</button>
        </form>
        {state.effects.map((effect) => (
          <fieldset className="tag-fields sheet-fields" key={effect.id}>
            <legend>{effect.name} · {effect.static ? 'Static ' : ''}{effect.kind}</legend>
            <label>Source<input
              key={effect.source}
              defaultValue={effect.source}
              onBlur={(event) => {
                const source = event.target.value
                if (source !== effect.source) update(effect.id, (item) => ({ ...item, source }))
              }}
            /></label>
            <div className="sheet-grid play-grid">
              {effect.static && <PlayNumber label="Baseline Magnitude" value={effect.baseline} onChange={(baseline) =>
                update(effect.id, (item) => ({ ...item, baseline }))
              } />}
              <PlayNumber label="Current Magnitude" value={effect.current}
                onChange={(current) => update(effect.id, (item) => ({ ...item, current: current ?? 0 }))}
                onStep={(delta) => update(effect.id, (item) => ({ ...item, current: stepValue(item.current, delta) }))}
              />
            </div>
            <label className="play-check"><input type="checkbox" checked={effect.active} onChange={(event) => {
              const active = event.target.checked
              update(effect.id, (item) => ({ ...item, active }))
            }} /> Active</label>
            <button type="button" className="text-button" onClick={() =>
              edit((current) => ({ ...current, effects: current.effects.filter(({ id }) => id !== effect.id) }))
            }>Remove effect</button>
          </fieldset>
        ))}
      </div>
    </details>
  )
}

export function Counters({ state, edit, skills }: { state: EntityPlay; edit: EditEntity; skills: SkillChoice[] }) {
  const [name, setName] = useState('')
  const [skillId, setSkillId] = useState('')
  const [scope, setScope] = useState<(typeof resetScopes)[number]>('Manual')

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    const skill = skills.find(({ id }) => id === skillId)
    const tracker = {
      id: crypto.randomUUID(), name: name.trim(), skillId: skill?.id ?? null,
      skillName: skill?.name ?? '', count: 0, scope,
    }
    edit((current) => ({ ...current, trackers: [...current.trackers, tracker] }))
    setName('')
  }

  function update(id: string, change: (count: number) => number) {
    edit((current) => ({
      ...current,
      trackers: current.trackers.map((tracker) => tracker.id === id ? { ...tracker, count: change(tracker.count) } : tracker),
    }))
  }

  return (
    <details className="sheet-item play-details">
      <summary>Skill counters ({state.trackers.length})</summary>
      <div className="sheet-fields">
        <form onSubmit={add} className="sheet-fields">
          <label>Counter name<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
          <div className="sheet-grid play-grid">
            <label>Skill
              <select value={skillId} onChange={(event) => setSkillId(event.target.value)}>
                <option value="">General counter</option>
                {skills.map((skill) => <option value={skill.id} key={skill.id}>{skill.name}</option>)}
              </select>
            </label>
            <label>Reset scope
              <select value={scope} onChange={(event) => {
                const selected = resetScopes.find((item) => item === event.target.value)
                if (selected) setScope(selected)
              }}>
                {resetScopes.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
          </div>
          <button className="secondary-button">Add counter</button>
        </form>
        {state.trackers.map((tracker) => (
          <fieldset className="tag-fields sheet-fields" key={tracker.id}>
            <legend>{tracker.name}</legend>
            <p>{skills.find(({ id }) => id === tracker.skillId)?.name ?? (tracker.skillName || 'General counter')} · {tracker.scope}</p>
            <PlayNumber label="Count" value={tracker.count}
              onChange={(count) => update(tracker.id, () => count ?? 0)}
              onStep={(delta) => update(tracker.id, (count) => stepValue(count, delta))}
            />
            <button type="button" className="text-button" onClick={() =>
              edit((current) => ({ ...current, trackers: current.trackers.filter(({ id }) => id !== tracker.id) }))
            }>Remove counter</button>
          </fieldset>
        ))}
      </div>
    </details>
  )
}
