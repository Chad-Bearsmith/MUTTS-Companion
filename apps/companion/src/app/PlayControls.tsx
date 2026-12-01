import { SheetIcon } from './SheetIcon'
import { createPortal } from 'react-dom'
import type { FormEvent } from 'react'
import { applyAward, cleanupPlay, pendingImprovements } from '../library/session-improvement'
import type { SessionChange } from '../library/session-improvement'
import { NativeFields } from './NativeFields'
import type { FieldViews } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { PlayControl, SheetMode } from '@mutts/core/domain/sheet-layout'
import { Check } from './Check'
import { Fragment, useEffect, useRef, useState } from 'react'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { conditionResets } from '@mutts/core/domain/play'
import type { EntityPlay, PlayState } from '@mutts/core/domain/play'
import type { EditEntity } from './EffectAndCounters'
import { PlayNumber, stepValue } from './PlayNumber'

function ActionPoints({ label, state, edit }: { label: string; state: EntityPlay; edit: EditEntity }) {
  return <><PlayNumber label={label} disabled={state.defeated} value={state.ap ?? 0}
    onChange={(ap) => edit((current) => ({ ...current, ap: current.defeated ? 0 : ap }))}
    onStep={(delta) => edit((current) => ({ ...current, ap: current.defeated ? 0 : stepValue(current.ap ?? 0, delta) }))} />
    {state.defeated && <p className="sheet-note">{label === 'Parent Action Points' ? 'Parent is Defeated' : 'Defeated'} · AP locked at 0</p>}</>
}

export function PlayControls({ state, play, independent, autonomous, thresholds, edit, editParent, enemy, hidden = [], mode = 'play', settings }: {
  state: EntityPlay
  play: PlayState
  independent: boolean
  autonomous: boolean
  enemy: boolean
  hidden?: readonly PlayControl[]
  mode?: SheetMode
  settings?: NativeFieldSetting[]
  thresholds: { defeat: number | null; ap: number | null }
  edit: EditEntity
  editParent: EditEntity
}) {
  const damageLocked = enemy && play.enemyDamageLocked === true
  const enemyNote = enemy && state.defeated
    ? <p className="sheet-note">{damageLocked ? 'Removed from combat. Damage can be reduced after combat ends.' : 'Defeated. Recovery is at the GM’s discretion.'}</p>
    : null
  const views: FieldViews = {
    damage: (label) => <PlayNumber label={label ?? 'Damage Value'} value={state.damage} min={damageLocked ? state.damage : undefined}
      onChange={(damage) => edit((current) => ({ ...current, damage }))}
      onStep={(delta) => edit((current) => ({ ...current, damage: stepValue(current.damage, delta) }))} />,
    defeatThreshold: (label) => <p className="threshold-line">{label ?? 'Defeat Threshold'} <strong
      title={state.defeatThreshold !== null ? 'Override' : undefined}>{thresholds.defeat ?? '—'}</strong></p>,
    defeated: (label) => <Check label={label ?? 'Defeated'} caption={label ?? 'Defeated'} checked={state.defeated}
      disabled={damageLocked} onChange={(defeated) => edit((current) => ({ ...current, defeated, ap: defeated && current.ap !== null ? 0 : current.ap }))} />,
    ap: (label) => (!independent || autonomous) && <ActionPoints label={label ?? (independent ? 'Autonomous AP' : 'Action Points')}
      state={state} edit={edit} />,
    apThreshold: (label) => !independent && <p className="threshold-line">{label ?? 'Action Point Threshold'} <strong
      title={state.apThreshold !== null ? 'Override' : undefined}>{thresholds.ap ?? '—'}</strong></p>,
  }
  if (settings) return <section className="panel sheet-fields play-trackers" aria-label="Play trackers">
    <NativeFields section="trackers" mode={mode} settings={settings} legacyHidden={hidden} views={views} />
    {enemyNote}
  </section>

  return <NativeFields section="trackers" mode={mode} legacyHidden={hidden} views={views} defaults={(draw) => {
    const damage = ['damage', 'defeatThreshold', 'defeated'].map(draw)
    const actions = [draw('ap'), draw('apThreshold')]
    const left = damage.some(Boolean)
    const right = actions.some(Boolean) || !!enemyNote || independent
    if (!left && !right) return null
    return <section className={`sheet-grid compact-play-grid play-trackers${left && right ? '' : ' single-tracker'}`} aria-label="Play trackers">
      {left && <div className="panel sheet-fields">{!hidden.includes('damage') && !hidden.includes('defeatThreshold') && thresholds.defeat !== null && thresholds.defeat > 0 && <progress className="meter-fill damage" aria-label="Damage toward Defeat Threshold" max={thresholds.defeat} value={state.damage} />}
        {damage.map((node, index) => <Fragment key={index}>{node}</Fragment>)}</div>}
      {right && <div className="panel sheet-fields">
        {independent && <ActionPoints label="Parent Action Points" state={play.root} edit={editParent} />}
        {actions[0]}{!independent && !hidden.includes('ap') && !hidden.includes('apThreshold') && thresholds.ap !== null && thresholds.ap > 0 && <progress className="meter-fill ap" aria-label="AP toward end-of-turn threshold" max={thresholds.ap} value={state.ap ?? 0} />}{enemyNote}{actions[1]}
      </div>}
    </section>
  }} />
}

export function PlayCleanup({ play, sheet, save, revision, onFinish, applyScene }: {
  play: PlayState
  sheet: CharacterSheet
  revision: number
  save: (change: (play: PlayState) => PlayState, expectedRevision: number) => Promise<void>
  onFinish?: (change: SessionChange) => Promise<void>
  applyScene?: (change: SessionChange) => Promise<void>
}) {
  const [prompt, setPrompt] = useState<{ session: boolean; revision: number } | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = prompt?.session ? pendingImprovements(sheet, play) : []
  const resetting = prompt ? [play.root, ...play.independent.map(({ state }) => state)].flatMap(state =>
    state.effects.filter(effect => conditionResets(effect, prompt.session))) : []
  const expired = resetting.filter(effect => !effect.static).length
  const restored = resetting.filter(effect => effect.static && effect.baseline !== null).length
  useEffect(() => { if (prompt) dialog.current?.showModal() }, [prompt])
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [])
  function open(session: boolean) {
    if (menu.current) {
      menu.current.open = false
      menu.current.querySelector('summary')?.focus()
    }
    setError('')
    setPrompt({ session, revision })
  }
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (busy || !prompt) return
    if (prompt.revision !== revision) { setError('The sheet changed. Reopen the review before confirming.'); return }
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try {
      if (!prompt.session) {
        if (applyScene) await applyScene((source, current) => ({ sheet: source, play: cleanupPlay(current, source, false) }))
        else await save(current => cleanupPlay(current, sheet, false), prompt.revision)
        setPrompt(null)
        return
      }
      const awards = pending.map(entry => {
        const raw = data.get(entry.key)
        const gain = Number(raw)
        if (raw === null || raw === '' || !Number.isSafeInteger(gain) || gain < 0) throw new Error('Enter a whole BP gain for each Skill.')
        return { ...entry, gain }
      })
      await onFinish?.((source, current) => {
        const result = structuredClone(source)
        for (const { owner, skillId, gain } of awards) applyAward(result, owner, skillId, gain, sheet)
        return { sheet: result, play: cleanupPlay(current, result, true) }
      })
      setPrompt(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save these changes. Try again.')
    } finally { setBusy(false) }
  }
  return <div className="sheet-cleanup"><details ref={menu}
    onKeyDown={event => {
      if (event.key === 'Escape' && event.currentTarget.open) {
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }
    }} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
    }}><summary><SheetIcon name="Session" /><span>Session Actions</span><SheetIcon name="Chevron" /></summary>
    <div className="session-choices">
      <button type="button" aria-label="End Scene/Combat" onClick={() => open(false)}>
        <SheetIcon name="Scene" /><span><b>End Scene/Combat</b><small>Reset scene resources. Keep Improvement marks.</small></span></button>
      <button type="button" aria-label="End Session" disabled={!onFinish} onClick={() => open(true)}>
        <SheetIcon name="Session" /><span><b>End Session</b><small>Enter earned BP and reset session trackers.</small></span></button>
    </div></details>
    {prompt && createPortal(<dialog ref={dialog} className="session-dialog" aria-labelledby="cleanup-title"
      onCancel={event => { if (busy) event.preventDefault(); else setPrompt(null) }}>
      <form onSubmit={confirm}><h2 id="cleanup-title"><SheetIcon name={prompt.session ? 'Session' : 'Scene'} />{prompt.session ? 'End Session' : 'End Scene/Combat'}</h2>
        {prompt.session && <><p>{pending.length ? 'Enter the BP gained at the table for each marked Skill. Enter 0 for no gain.' : 'No Skills marked for Improvement.'}</p>
          {pending.map(entry => <label className="award-row" key={entry.key}><span><b>{entry.label}</b><small>Unmodified target {entry.target ?? '—'}</small></span>
            <span>BP gained<input required aria-label={'BP gained for ' + entry.label} name={entry.key} min="0" step="1" type="number" inputMode="numeric" /></span></label>)}</>}
        <ul className="cleanup-summary">
          <li>Reset Action Points and {prompt.session ? 'scene and session counters' : 'scene counters'} for this sheet and its Independents.</li>
          <li>Remove {expired} temporary {expired === 1 ? 'condition' : 'conditions'} and restore {restored} Static {restored === 1 ? 'Magnitude' : 'Magnitudes'}.</li>
          {sheet.skills.some(skill => skill.function === 'Independent') && <li>Independents with Reset also clear Damage Value and Defeated.</li>}
          <li>{prompt.session ? 'Clear Improvement marks after applying the gains.' : 'Keep Improvement marks for End Session.'}</li>
        </ul>
        {error && <p role="alert">{error}</p>}
        <div className="backup-actions"><button className="secondary-button" type="button" disabled={busy} onClick={() => setPrompt(null)}>Cancel</button>
          <button className="primary-button" disabled={busy}>{prompt.session ? 'Confirm End Session' : 'Confirm End Scene/Combat'}</button></div>
      </form></dialog>, document.body)}
  </div>
}
