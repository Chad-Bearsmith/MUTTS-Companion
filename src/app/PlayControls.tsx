import { useState } from 'react'
import type { Character } from '../domain/character'
import { baseThresholds, editEntity, emptyPlay, entityPlay, startSession } from '../domain/play'
import type { EntityPlay, Improvement, PlayState } from '../domain/play'
import type { IndependentSkill } from '../domain/sheet'
import { CharacterChangedError } from '../storage/characters'
import { Counters, Effects } from './EffectAndCounters'
import type { SkillChoice } from './EffectAndCounters'
import { PlayNumber, stepValue } from './PlayNumber'

function thresholdLabel(base: number | null, effective: number | null) {
  if (effective !== null) return `Effective threshold ${effective}`
  return base === null ? 'Threshold not entered' : `Base threshold ${base}`
}

function ImprovementMarks({ state, skills, edit }: {
  state: EntityPlay
  skills: SkillChoice[]
  edit: (action: (state: EntityPlay) => EntityPlay) => void
}) {
  const archived = state.improvement.filter((mark) => !skills.some(({ id }) => id === mark.skillId))
  const choices = [...skills, ...archived.map(({ skillId, name }) => ({ id: skillId, name }))]
  const pending = state.improvement.filter(({ status }) => status === 'pending').length
  return (
    <details className="sheet-item play-details">
      <summary>Improvement ({pending} pending)</summary>
      <div className="sheet-fields">
        {choices.length === 0 && <p>Add Skills in Build to record Improvement.</p>}
        {choices.map(({ id, name }) => (
          <label key={id}>{name} Improvement
            <select
              value={state.improvement.find((mark) => mark.skillId === id)?.status ?? ''}
              onChange={(event) => {
                const status = event.target.value
                edit((current) => {
                  const remaining = current.improvement.filter((mark) => mark.skillId !== id)
                  return {
                    ...current,
                    improvement: status === 'pending' || status === 'resolved'
                      ? [...remaining, { skillId: id, name, status }]
                      : remaining,
                  }
                })
              }}
            >
              <option value="">Unmarked</option><option value="pending">Pending</option><option value="resolved">Resolved</option>
            </select>
          </label>
        ))}
      </div>
    </details>
  )
}

function pendingMarks(play: PlayState): Improvement[] {
  return [play.root, ...play.independent.map(({ state }) => state)]
    .flatMap(({ improvement }) => improvement.filter(({ status }) => status === 'pending'))
}

export function PlayControls({ character, independent, onChange }: {
  character: Character
  independent?: IndependentSkill
  onChange: (change: (play: PlayState) => PlayState) => Promise<void>
}) {
  const [error, setError] = useState('')
  const play = character.play ?? emptyPlay()
  const state = entityPlay(play, independent?.id)
  const skills = independent
    ? independent.entity?.skills ?? []
    : [{ id: 'health', name: 'Health' }, { id: 'stamina', name: 'Stamina' }, ...(character.sheet?.skills ?? [])]
  const base = baseThresholds(
    independent ? independent.total : character.sheet?.health.total ?? null,
    independent ? null : character.sheet?.stamina.total ?? null,
  )

  function save(action: (play: PlayState) => PlayState) {
    setError('')
    void onChange(action).catch((failure) => {
      setError(failure instanceof CharacterChangedError ? failure.message : 'Could not save this play change. Try again.')
    })
  }

  function edit(action: (state: EntityPlay) => EntityPlay) {
    save((current) => editEntity(current, independent?.id, action))
  }

  function newSession() {
    const pending = pendingMarks(play)
    const warning = pending.length ? `\nPending Improvement marks: ${pending.map(({ name }) => name).join(', ')}.` : ''
    if (!window.confirm(`Start a new session? Improvement marks will clear. Other trackers keep their values.${warning}`)) return
    const reviewed = JSON.stringify(pending)
    const startedAt = new Date().toISOString()
    save((current) => {
      if (JSON.stringify(pendingMarks(current)) !== reviewed) {
        throw new CharacterChangedError('The Improvement marks changed. Review them before starting a new session.')
      }
      return startSession(current, startedAt)
    })
  }

  return (
    <section className="sheet-fields play-controls" aria-label="Play trackers">
      {error && <p className="notice" role="alert">{error}</p>}
      <div className="sheet-grid play-grid">
        <div className="panel sheet-fields">
          <PlayNumber
            label="Damage Value" value={state.damage}
            onChange={(damage) => edit((current) => ({ ...current, damage: damage ?? 0 }))}
            onStep={(delta) => edit((current) => ({ ...current, damage: stepValue(current.damage, delta) }))}
          />
          <p className="sheet-note">{thresholdLabel(base.defeat, state.defeatThreshold)}</p>
          <label className="play-check"><input type="checkbox" checked={state.defeated} onChange={(event) => {
            const defeated = event.target.checked
            edit((current) => ({ ...current, defeated }))
          }} /> Defeated</label>
        </div>
        <div className="panel sheet-fields">
          {independent && (
            <>
              <p>Parent Action Points <strong>{play.root.ap ?? 0}</strong></p>
              <label className="play-check"><input type="checkbox" checked={state.ap !== null} onChange={(event) => {
                const enabled = event.target.checked
                edit((current) => ({ ...current, ap: enabled ? current.ap ?? 0 : null }))
              }} /> Track Autonomous AP</label>
            </>
          )}
          {state.ap !== null && <PlayNumber
            label={independent ? 'Autonomous AP' : 'Action Points'} value={state.ap}
            onChange={(ap) => edit((current) => ({ ...current, ap: ap ?? 0 }))}
            onStep={(delta) => edit((current) => ({ ...current, ap: stepValue(current.ap ?? 0, delta) }))}
          />}
          {!independent && <p className="sheet-note">{thresholdLabel(base.ap, state.apThreshold)} · End-of-turn retention</p>}
        </div>
      </div>
      <details className="sheet-item play-details">
        <summary>Effective thresholds</summary>
        <div className="sheet-fields">
          <PlayNumber label="Effective Defeat Threshold" value={state.defeatThreshold} onChange={(defeatThreshold) =>
            edit((current) => ({ ...current, defeatThreshold }))
          } />
          {!independent && <PlayNumber label="Effective AP Threshold" value={state.apThreshold} onChange={(apThreshold) =>
            edit((current) => ({ ...current, apThreshold }))
          } />}
          <p className="sheet-note">Clear an entry to show the base threshold. Apply Defeat, recovery, and AP retention at the table.</p>
        </div>
      </details>
      <Effects state={state} edit={edit} />
      <Counters state={state} edit={edit} skills={skills} />
      <ImprovementMarks state={state} skills={skills} edit={edit} />
      {!independent && (
        <details className="sheet-item play-details">
          <summary>Session notes and Wealth</summary>
          <div className="sheet-fields">
            <label>Session notes<textarea
              key={play.notes}
              defaultValue={play.notes}
              onBlur={(event) => {
                const notes = event.target.value
                if (notes !== play.notes) save((current) => ({ ...current, notes }))
              }}
            /></label>
            <PlayNumber label="Wealth" value={play.wealth} onChange={(wealth) => save((current) => ({ ...current, wealth }))} />
            <button type="button" className="secondary-button" onClick={newSession}>Start new session</button>
          </div>
        </details>
      )}
    </section>
  )
}
