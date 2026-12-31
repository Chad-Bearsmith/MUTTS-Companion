import {hasUnresolved} from '../library/combat-copy'
import {TrackedTurn} from './TrackedTurn'
import {ResourceRoll,type ResourceProps} from './RollFields'
import {SheetDialog} from './SheetDialog'
import { frozenBoons } from '@mutts/core/library/activation'
import { improvementResult } from '@mutts/core/library/training'
import { chooseUniversal, universalAdvancement, universalRow } from '@mutts/core/library/universal-improvement'
import { TrainingDialog } from './TrainingDialog'
import { SheetIcon } from './SheetIcon'
import { createPortal } from 'react-dom'
import type { FormEvent } from 'react'
import { applyAward, cleanupPlay, payForTraining, pendingImprovements, trainingOptions } from '../library/session-improvement'
import type { SessionChange } from '../library/session-improvement'
import { NativeFields } from './NativeFields'
import type { FieldViews } from './NativeFields'
import type { NativeFieldSetting } from '@mutts/core/domain/native-sheet-fields'
import type { PlayControl, SheetMode } from '@mutts/core/domain/sheet-layout'
import { Check } from './Check'
import { Fragment, useContext, useEffect, useId, useRef, useState } from 'react'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { conditionResets, recoveryBlock } from '@mutts/core/domain/play'
import type { EntityPlay, PlayState } from '@mutts/core/domain/play'
import type { EditEntity } from './EffectAndCounters'
import { PlayNumber, stepValue } from './PlayNumber'

function ActionPoints({ trigger,label, state, edit, removed }: { removed?:boolean; trigger?: React.ReactNode; label: string; state: EntityPlay; edit: EditEntity }) {
  const tracked=useContext(TrackedTurn)
  const locked=removed || !!tracked?.actor.review?.gmRoll?.reserved || !!tracked?.turn && tracked.round===1
  return <><PlayNumber trigger={trigger} icon="Stamina" label={label} disabled={locked||state.defeated} value={state.ap ?? 0}
    onChange={(ap) => edit((current) => ({ ...current, ap: current.defeated ? 0 : ap }))}
    onStep={(delta) => edit((current) => ({ ...current, ap: current.defeated ? 0 : stepValue(current.ap ?? 0, delta) }))} />
    {state.defeated && <small className="ap-lock">AP locked at 0</small>}</>
}

export function PlayControls({ roll,state, play, independent, pools, thresholds, edit, editParent, enemy, hidden = [], mode = 'play', settings }: {
  roll:ResourceProps
  state: EntityPlay
  play: PlayState
  independent: boolean
  pools: {own:boolean; parent:boolean}
  enemy: boolean
  hidden?: readonly PlayControl[]
  mode?: SheetMode
  settings?: NativeFieldSetting[]
  thresholds: { defeat: number | null; ap: number | null }
  edit: EditEntity
  editParent: EditEntity
}) {
  const tracked=useContext(TrackedTurn)
  const removed=!!roll.owner && tracked?.actor.review?.children?.[roll.owner.id]===null
  const inCombat=!tracked || !!tracked.turn
  const damageLocked = !!state.recoveryLocked || enemy && play.enemyDamageLocked === true
  const block = recoveryBlock(state.damage, thresholds.defeat, damageLocked)
  const recovery = state.defeated && (block
    ? <small>{block === 'locked' ? 'Locked until combat ends.' : 'Reduce Damage below threshold.'}</small>
    : <button type="button" className="secondary-button" onClick={() => edit(current =>
        recoveryBlock(current.damage, thresholds.defeat, damageLocked) ? current : { ...current, defeated: false }
      )}>Recover</button>)
  const views: FieldViews = {
    damage: (label) => <PlayNumber trigger={!enemy&&<ResourceRoll {...roll} kind="recovery"/>} icon="Damage" label={label ?? 'Damage Value'} value={state.damage} min={damageLocked ? state.damage : undefined}
      onChange={(damage) => edit((current) => ({ ...current, damage }))}
      onStep={(delta) => edit((current) => ({ ...current, damage: stepValue(current.damage, delta) }))} />,
    defeatThreshold: (label) => <p className="threshold-line">{label ?? 'Defeat Threshold'} <strong
      title={state.defeatThreshold !== null ? 'Override' : undefined}>{thresholds.defeat ?? '—'}</strong>{state.defeatThreshold !== null && ' · saved override'}</p>,
    defeated: (label) => <div className="defeat-controls">
      <Check label={label ?? 'Defeated'} caption={label ?? 'Defeated'} checked={state.defeated}
        disabled={state.defeated || damageLocked} onChange={() => edit(current => ({
          ...current, defeated: true, ap: current.ap === null ? null : 0,
        }))} />
      {recovery}
      {enemy && state.defeated && !damageLocked && <small>Recovery at GM discretion.</small>}
    </div>,
    ap: (label) => !inCombat ? null : <>{pools.parent && <ActionPoints label="Parent Action Points" state={play.root} edit={editParent}/>}
      {pools.own && <ActionPoints removed={removed} trigger={!removed && <ResourceRoll {...roll} kind="ap"/>} label={label ?? (independent ? 'Autonomous AP' : 'Action Points')} state={state} edit={edit}/>}</>,
    apThreshold: (label) => (!independent || pools.own) && <p className="threshold-line">{label ?? 'Action Point Threshold'} <strong
      title={state.apThreshold !== null ? 'Override' : undefined}>{thresholds.ap ?? '—'}</strong>{state.apThreshold !== null && ' · saved override'}</p>,
  }
  if (settings) return <section className="panel sheet-fields play-trackers" aria-label="Play trackers">
    <NativeFields section="trackers" mode={mode} settings={settings} legacyHidden={hidden} views={views} />
  </section>

  return <NativeFields section="trackers" mode={mode} legacyHidden={hidden} views={views} defaults={(draw) => {
    const damage = ['damage', 'defeatThreshold', 'defeated'].map(draw)
    const actions = [draw('ap'), draw('apThreshold')]
    const left = damage.some(Boolean)
    const right = actions.some(Boolean) || independent
    if (!left && !right) return null
    return <section className={`sheet-grid compact-play-grid play-trackers${left && right ? '' : ' single-tracker'}`} aria-label="Play trackers">
      {left && <div className="panel sheet-fields">{!hidden.includes('damage') && !hidden.includes('defeatThreshold') && thresholds.defeat !== null && thresholds.defeat > 0 && <progress className="meter-fill damage" aria-label="Damage toward Defeat Threshold" max={thresholds.defeat} value={state.damage} />}
        {damage.map((node, index) => <Fragment key={index}>{node}</Fragment>)}</div>}
      {right && <div className="panel sheet-fields">
        {actions[0]}{pools.own && !hidden.includes('ap') && !hidden.includes('apThreshold') && thresholds.ap !== null && thresholds.ap > 0 && <progress className="meter-fill ap" aria-label="AP toward end-of-turn threshold" max={thresholds.ap} value={state.ap ?? 0} />}{actions[1]}
      </div>}
    </section>
  }} />
}

// Skill Improvement uses the unmodified target for both the preview and the saved award.
function reviewRoll(entry: ReturnType<typeof pendingImprovements>[number], raw: string) {
  const target = entry.target
  const die = Number(raw)
  const valid = /^[0-9]{1,3}$/.test(raw) && die >= 1 && die <= 100
  const missingTarget = target === null || !Number.isSafeInteger(target)
  const award = !missingTarget && valid ? { ...entry, die, ...improvementResult(die, target) } : null
  return { entry, raw, missingTarget, award }
}

type SessionAward = NonNullable<ReturnType<typeof reviewRoll>['award']>

export function CleanupButton({ action, play, sheet, revision, beforeReview, onApply }: {
  beforeReview?: () => Promise<{revision: number} | undefined>
  action: 'scene' | 'session'
  play: PlayState
  sheet: CharacterSheet
  revision: number
  onApply: (change: SessionChange, expectedRevision: number) => Promise<void>
}) {
  const [results, setResults] = useState<{ awards: SessionAward[]; cost: number }>()
  const session = action === 'session'
  const enemy = isEnemy(sheet.sheetType)
  const label = session ? 'End Session' : 'End Scene/Combat'
  const titleId = useId()
  const [reviewRevision, setReviewRevision] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const pending = reviewRevision !== null && session ? pendingImprovements(sheet, play) : []
  const [rolls, setRolls] = useState<Record<string, string>>({})
  const [choosingTraining, setChoosingTraining] = useState(false)
  const [training, setTraining] = useState<string[]>([])
  const options = reviewRevision !== null && session ? trainingOptions(sheet, play) : []
  const selected = options.filter(item => training.includes(item.key))
  const price = selected.reduce((sum, row) => sum + (row.price ?? 0), 0)
  const balance = play.wealth ?? 0
  const insufficient = price > balance || !Number.isSafeInteger(price)
  const [choice, setChoice] = useState('')
  const rows = [...pending, ...selected]
  const universal = rows.some(row => row.key === universalRow.key) ? universalAdvancement(sheet) : null
  const improvements = rows.filter(row => row.key !== universalRow.key)
  const chosen = universal?.choices.find(row => row.skillId === choice && !row.problem)
  if (chosen) {
    const { skillId, label, target } = chosen
    improvements.unshift({ skillId, label, target, owner: '', key: JSON.stringify(['', skillId]) })
  }
  const review = improvements.map(entry => reviewRoll(entry, rolls[entry.key] ?? ''))
  const awards = review.flatMap(row => row.award ? [row.award] : [])
  const canConfirm = !busy && !insufficient && (!universal || !!chosen) && awards.length === review.length
  const unresolved = reviewRevision !== null && hasUnresolved(play)
  const resetting = !session && reviewRevision !== null ? [{id:'', state:play.root}, ...play.independent].flatMap(({id,state}) => {
    const owner = sheet.skills.find(s => s.id === id)
    const frozen = frozenBoons([...sheet.skills,...(owner?.function === 'Independent' ? owner.entity?.skills ?? [] : [])],state)
    return state.effects.filter(effect => !frozen.has(effect.id) && conditionResets(effect, session))
  }) : []
  const expired = resetting.filter(effect => !effect.static).length
  const restored = resetting.filter(effect => effect.static && effect.baseline !== null).length
  useEffect(() => { if (reviewRevision !== null) dialog.current?.showModal() }, [reviewRevision])

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (!canConfirm || reviewRevision === null) return
    if (reviewRevision !== revision) { setError('The sheet changed. Reopen the review before confirming.'); return }
    setBusy(true)
    try {
      await onApply((source, current) => {
        if (universal) chooseUniversal(source, choice)
        const paid = payForTraining(source, current, selected)
        const result = awards.length ? structuredClone(source) : source
        for (const { owner, skillId, bp } of awards) applyAward(result, owner, skillId, bp, sheet)
        return { sheet: result, play: cleanupPlay(paid, result, session) }
      }, reviewRevision)
      if(session&&!enemy)setResults({awards,cost:price})
      dialog.current?.close()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save these changes. Try again.')
    } finally { setBusy(false) }
  }
  return <>
    <button type="button" ref={trigger} className="secondary-button" aria-haspopup="dialog"
      onClick={async () => {
        const current = beforeReview ? await beforeReview() : { revision }
        if (!current) return
        setError('')
        setRolls({})
        setTraining([])
        setChoice('')
        setReviewRevision(current.revision)
      }}>{label}</button>
    {results && <SheetDialog title="Skill Improvement" caption="End Session" onClose={()=>setResults(undefined)}>
      {results.awards.map(row=><details className="improvement-result" key={row.key}>
        <summary><strong>{row.label}</strong><span>✓ Applied · +{row.bp} BP</span></summary>
        <small>D100 {row.die} vs {row.target} · {row.outcome}</small>
      </details>)}
      {!!results.cost && <p>Training · {results.cost}¤ paid</p>}
      <p className="sheet-note">Improvement marks cleared. Any Tag upgrades are your choice.</p>
      <div className="condition-actions"><button className="primary-button" type="button" onClick={()=>setResults(undefined)}>Done</button></div>
    </SheetDialog>}
    {reviewRevision !== null && createPortal(<dialog ref={dialog} className={session ? "session-dialog end-session" : "session-dialog"} aria-labelledby={titleId}
      onCancel={event => { if (busy) event.preventDefault() }}
      onClose={() => { setReviewRevision(null); trigger.current?.focus({ preventScroll: true }) }}>
      <form onSubmit={confirm}><h2 id={titleId}><SheetIcon name={session ? 'Session' : 'Scene'} />{label}</h2>
        {session && !enemy && <>
          <div className="training-bar">
            <button className="secondary-button" type="button" aria-haspopup="dialog" disabled={busy || !options.length}
              onClick={() => setChoosingTraining(true)}>Train Skills{selected.length > 0 && ' (' + selected.length + ')'}</button>
            {!!selected.length && <span className="sheet-note" role="status">Training {price}¤ · Wealth {balance} → {balance - price}{insufficient && ' · Insufficient Wealth'}</span>}
          </div>
          {universal && <fieldset className="universal-choice">
            <legend>Universal Skills</legend>
            <small>{universal.problem ? 'Review Health and Stamina BP in Build.' : 'Choose one before rolling against its unmodified total.'}</small>
            <div>{universal.choices.map(row => <label key={row.skillId}>
              <input type="radio" name="universal" aria-label={'Improve ' + row.label} value={row.skillId}
                checked={choice === row.skillId} disabled={row.problem} onChange={() => setChoice(row.skillId)} />
              {row.label}<b>{row.problem ? '—' : row.target}</b>
            </label>)}</div>
          </fieldset>}
          <p>{rows.length ? 'Enter each D100 roll against the unmodified target.' : 'No Skills marked for Improvement.'}</p>
          {review.map(({ entry, raw, missingTarget, award }) => {
            const change = (value: string) => {
              if (value === '' || /^(?:[1-9][0-9]?|100)$/.test(value)) {
                setRolls(current => ({ ...current, [entry.key]: value }))
              }
            }
            const step = (delta: number) => {
              const next = Number(raw) + delta
              change(String(next))
            }
            const label = 'D100 roll for ' + entry.label
            return <div className="award-row" key={entry.key}>
              <span><b>{entry.label}</b><small>{missingTarget ? 'Review Skill Total in Build' : 'Target ' + entry.target}</small></span>
              <span className="award-stepper">
                <button type="button" className="secondary-button" aria-label={'Decrease ' + label}
                  disabled={!award || award.die === 1} onClick={() => step(-1)}>−</button>
                <input required aria-label={label} type="text" inputMode="numeric" autoComplete="off" placeholder="D100"
                  value={raw} disabled={missingTarget} onChange={e => change(e.target.value)}
                  onKeyDown={e => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
                    e.preventDefault()
                    step(e.key === 'ArrowUp' ? 1 : -1)
                  }}/>
                <button type="button" className="secondary-button" aria-label={'Increase ' + label}
                  disabled={missingTarget || award?.die === 100} onClick={() => step(1)}>+</button>
              </span>
              <output aria-label={'BP gain for ' + entry.label}>{award ? '+' + award.bp + ' BP' : '—'}</output>
            </div>
          })}</>}
        {unresolved && <p role="alert">{session?'Ending the session will clear unresolved Skill uses.':'Unresolved Skills and effects will be lost.'}</p>}
        {!session && <details open><summary>Cleanup</summary><ul className="cleanup-summary">
          <li>Reset Action Points and scene counters for this sheet and its Independents.</li>
          <li>Remove {expired} temporary {expired === 1 ? 'condition' : 'conditions'} and restore {restored} Static {restored === 1 ? 'Magnitude' : 'Magnitudes'}.</li>
          {sheet.skills.some(skill => skill.function === 'Independent') && <li>Independents with Reset also clear Damage Value and Defeated.</li>}
          {!enemy && <li>Keep Improvement marks for End Session.</li>}
        </ul></details>}
        {error && <p role="alert">{error}</p>}
        <div className="backup-actions"><button className="secondary-button" type="button" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary-button" disabled={!canConfirm}>{session ? 'Confirm End Session' : 'Confirm'}</button></div>
      </form></dialog>, document.body)}
    {choosingTraining && <TrainingDialog sheet={sheet} options={options} selected={training} balance={balance}
      onClose={() => setChoosingTraining(false)} onConfirm={keys => {
        const retained = new Set([...pending.map(row => row.key), ...keys])
        if (retained.has(universalRow.key) && chosen) retained.add(JSON.stringify(['', chosen.skillId]))
        else setChoice('')
        setRolls(current => Object.fromEntries(Object.entries(current).filter(([key]) => retained.has(key))))
        setTraining(keys)
        setChoosingTraining(false)
      }}/>}
  </>
}
