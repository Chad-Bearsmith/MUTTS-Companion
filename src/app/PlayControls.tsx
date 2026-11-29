import { Check } from './Check'
import { useState } from 'react'
import type { CharacterSheet, IndependentSkill } from '../domain/sheet'
import { endScene, endSession } from '../domain/play'
import type { EntityPlay, PlayState } from '../domain/play'
import { coreReference } from '../library/core'
import { findLinkedTag } from '../library/reference'
import type { EditEntity } from './EffectAndCounters'
import { PlayNumber, stepValue } from './PlayNumber'
import { alphabetical } from './alphabetical'

function ActionPoints({ label, state, edit }: { label: string; state: EntityPlay; edit: EditEntity }) {
  return <PlayNumber label={label} value={state.ap ?? 0}
    onChange={(ap) => edit((current) => ({ ...current, ap: current.defeated ? 0 : ap }))}
    onStep={(delta) => edit((current) => ({ ...current, ap: current.defeated ? 0 : stepValue(current.ap ?? 0, delta) }))} />
}

export function PlayControls({ state, play, independent, autonomous, thresholds, edit, editParent }: {
  state: EntityPlay
  play: PlayState
  independent: boolean
  autonomous: boolean
  thresholds: { defeat: number | null; ap: number | null }
  edit: EditEntity
  editParent: EditEntity
}) {
  return (
    <section className="sheet-grid compact-play-grid play-trackers" aria-label="Play trackers">
      <div className="panel sheet-fields">
        <PlayNumber label="Damage Value" value={state.damage}
          onChange={(damage) => edit((current) => ({ ...current, damage }))}
          onStep={(delta) => edit((current) => ({ ...current, damage: stepValue(current.damage, delta) }))} />
        <p className="threshold-line">Defeat Threshold <strong title={state.defeatThreshold !== null ? 'Override' : undefined}>{thresholds.defeat ?? '—'}</strong></p>
        <Check label="Defeated" caption="Defeated" checked={state.defeated} onChange={(defeated) =>
          edit((current) => ({ ...current, defeated, ap: defeated && current.ap !== null ? 0 : current.ap }))
        } />
      </div>
      <div className="panel sheet-fields">
        {independent && <ActionPoints label="Parent Action Points" state={play.root} edit={editParent} />}
        {(!independent || autonomous) && <ActionPoints label={independent ? 'Autonomous AP' : 'Action Points'} state={state} edit={edit} />}
        {!independent && <p className="threshold-line">Action Point Threshold <strong title={state.apThreshold !== null ? 'Override' : undefined}>{thresholds.ap ?? '—'}</strong></p>}
      </div>
    </section>
  )
}

export function PlayCleanup({ play, sheet, save, revision }: {
  play: PlayState
  sheet: CharacterSheet
  revision: number
  save: (change: (play: PlayState) => PlayState, expectedRevision?: number) => void
}) {
  const [prompt, setPrompt] = useState<'scene' | 'session' | null>(null)
  const [rolled, setRolled] = useState(false)
  const scoped = [play.root, ...play.independent.map(({ state }) => state)]
  const pending = [
    ...play.root.improvement.filter(({ status }) => status === 'pending')
      .map((mark) => ({ key: mark.skillId, name: sheet.skills.find(({ id }) => id === mark.skillId)?.name ?? mark.name })),
    ...play.independent.flatMap(({ id, state }) => {
      const independent = sheet.skills.find((skill): skill is IndependentSkill => skill.id === id && skill.function === 'Independent')
      return state.improvement.filter(({ status }) => status === 'pending').map((mark) => ({
        key: `${id}/${mark.skillId}`,
        name: `${independent?.entity?.skills.find(({ id }) => id === mark.skillId)?.name ?? mark.name} (${independent?.name ?? 'Independent Skill'})`,
      }))
    }),
  ]
  const expired = scoped.reduce((total, { effects }) => total + effects.filter(({ static: fixed, keepAfterScene }) => !fixed && !keepAfterScene).length, 0)
  const resetting = scoped.reduce((total, { effects }) => total + effects.filter(({ static: fixed, baseline, keepAfterScene, noReset }) =>
    fixed && baseline !== null && !keepAfterScene && !noReset).length, 0)

  function toggle(next: 'scene' | 'session') {
    setRolled(false)
    setPrompt(prompt === next ? null : next)
  }

  function confirm() {
    if (!prompt || (prompt === 'session' && pending.length && !rolled)) return
    const endingSession = prompt === 'session'
    const resetIds = new Set(sheet.skills.filter((skill) => skill.function === 'Independent' &&
      skill.tags.some((tag) => findLinkedTag(coreReference, tag)?.id === 'independent.reset')).map(({ id }) => id))
    const clean = endingSession ? endSession : endScene
    save((current) => {
      const independent = current.independent.map(({ id, state }) => ({ id, state: clean(state, resetIds.has(id)) }))
      return { ...current, root: clean(current.root, false), independent,
        startedAt: endingSession ? null : current.startedAt }
    }, revision)
    setPrompt(null)
  }

  return (
    <section className="panel sheet-fields" aria-label="Scene and session cleanup">
      <div className="character-action-row cleanup-action-row">
        <button type="button" className="secondary-button" aria-expanded={prompt === 'scene'}
          aria-controls={prompt === 'scene' ? 'cleanup-prompt' : undefined} onClick={() => toggle('scene')}>End Scene/Combat</button>
        <button type="button" className="secondary-button" aria-expanded={prompt === 'session'}
          aria-controls={prompt === 'session' ? 'cleanup-prompt' : undefined} onClick={() => toggle('session')}>End Session</button>
      </div>
      {prompt && <div id="cleanup-prompt" className="sheet-fields" role="group" aria-label={prompt === 'scene' ? 'Confirm scene cleanup' : 'Confirm session cleanup'}>
        {prompt === 'session' && <>
          <p>Session counters reset and Improvement marks clear when you confirm.</p>
          {pending.length > 0 && <>
            <p>Roll these marked Skills without modifiers, then record any earned Build Points and upgrades in Build.</p>
            <ul className="reference-rules">{alphabetical(pending, ({ name }) => name).map(({ key, name }) => <li key={key}>{name}</li>)}</ul>
          </>}
        </>}
        <p>Reset Action Points and clean up the scene for the character and its Independent Skills. Remove {expired} temporary {expired === 1 ? 'condition' : 'conditions'} and restore {resetting} Static {resetting === 1 ? 'Magnitude' : 'Magnitudes'}. Scene counters reset. Independent Skills with Reset also clear Damage Value and Defeated.</p>
        {prompt === 'session' && pending.length > 0 &&
          <Check label="I reviewed &amp; recorded the marked Improvements." caption="I reviewed &amp; recorded the marked Improvements." checked={rolled} onChange={setRolled} />}
        <button type="button" className="primary-button" disabled={prompt === 'session' && pending.length > 0 && !rolled} onClick={confirm}>
          {prompt === 'scene' ? 'Confirm End Scene/Combat' : 'Confirm End Session'}
        </button>
      </div>}
    </section>
  )
}
