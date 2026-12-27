import {playNotice} from './PlayNotice'
import { editEntity, entityPlay, type PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet, IndependentSkill } from '@mutts/core/domain/sheet'
import {TrackedTurn} from './TrackedTurn'
import {startTasks} from '../shared/turn-review'
import { useState, useId, useContext } from 'react'
import type { ChangePlay } from '../storage/characters'
import { apGain, marks, recordRoll, evaluateRoll, modes, type Roll } from '../library/rolls'
import { PlayNumber } from './PlayNumber'
import { SheetDialog } from './SheetDialog'
import { ActionButton } from './ActionButton'
import './rolls.css'
export function difficulty(value: number, change: (n: number) => void) {
  return (
    <PlayNumber
      wholeInput label="Difficulty Modifier"
      value={value}
      min={-Number.MAX_SAFE_INTEGER}
      onChange={change}
      onStep={(n) => change(value + n)}
    />
  )
}
export function Mode({ value, change }: { value: string; change: (m: string) => void }) {
  return (
    <label>
      Roll Mode
      <select value={value} onChange={(e) => change(e.target.value)}>
        {modes.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
    </label>
  )
}
export function Dice({
  r,
  change,
  mode,
  who = '',
  saved,
  description,
  mark,
}: {
  r: Roll
  change: (v: string) => void
  mode?: (v: string) => void
  who?: string
  saved?: string
  description?: string
  mark?: string
}) {
  const id = useId()
  function step(n: number) {
    const v = r.raw + n
    if (v > 0 && v <= 100) change(String(v))
  }
  const title = 'Enter the original D100 roll. Companion swaps the digits when needed.'
  const box = (
    <div className="play-stepper" title={title}>
      <button
        className="secondary-button"
        aria-label={'Decrease D100 ' + who}
        type="button"
        disabled={r.raw <= 1}
        onClick={() => step(-1)}
      >
        −
      </button>
      <input
        id={id}
        value={r.raw || ''}
        placeholder="D100"
        aria-label={('D100 ' + who).trim()}
        aria-description={title}
        inputMode="numeric"
        autoComplete="off"
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          if (/^(?:[1-9][0-9]?|100)?$/.test(e.target.value)) change(e.target.value)
        }}
        onKeyDown={(e) => {
          if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault()
            step(e.key === 'ArrowUp' ? 1 : -1)
          }
        }}
      />
      <button
        className="secondary-button"
        type="button"
        aria-label={'Increase D100 ' + who}
        disabled={r.raw === 100}
        onClick={() => step(1)}
      >
        +
      </button>
    </div>
  )
  const adjusted =
    r.valid && r.raw !== r.die ? (
      <output className="conversion">
        {r.raw} → <b>{r.die}</b>
      </output>
    ) : null
  const status = r.valid && (
    <span className={r.ok ? 'good' : 'bad'}>
      {r.tag}
      {description ? ' · ' + description : ''}
    </span>
  )
  return (
    <div className="roll-dice">
      {(r.message || !!adjusted) && (
        <div className="roll-pair">
          <span className={r.mode === 'Advantage' ? 'good' : r.mode === 'Disadvantage' ? 'bad' : 'neutral'}>{r.message}</span>
          {!mode && adjusted}
        </div>
      )}
      {mode ? (
        <>
          <div className="duo">
            <Mode value={r.selected} change={mode} />
            <div>
              <div className="dice-head">
                <label htmlFor={id}>D100</label>
                {adjusted}
              </div>
              {box}
            </div>
          </div>
          {status || (saved && <span className="neutral">{saved}</span>)}
        </>
      ) : (
        <div className="roll-pair">
          <div>
            <label htmlFor={id}>D100</label>
            {status}
          </div>
          {box}
        </div>
      )}
      {r.crit && mark && <div className="good">{mark} will be marked for Improvement</div>}
    </div>
  )
}
export type ResourceProps = {
  owner?: IndependentSkill
  name: string
  play: PlayState
  sheet: CharacterSheet
  health: number | null
  stamina: number | null
  revision: number
  onChange: ChangePlay
  threshold: number | null
  apCap: number | null
}
export function ResourceRoll({ kind, ...ctx }: ResourceProps & { kind: 'ap' | 'recovery' }) {
  const [error, fail] = useState(''),
    [busy, wait] = useState(false)
  const [open, show] = useState(false)
  const [val, set] = useState(''),
    [mod, change] = useState(0),
    [mode, choose] = useState('Ordinary')
  const recovery = kind === 'recovery',
    owner = ctx.owner,
    state = entityPlay(ctx.play, owner?.id)
  const tracked=useContext(TrackedTurn)
  const task=tracked?.turn===tracked?.actor.id && tracked && tracked.round>1
    ?startTasks(tracked.actor).rolls.find(r=>r.recovery===recovery && r.owner?.id===owner?.id):undefined
  if(tracked?.turn&&!task)return null
  const { health, threshold } = ctx
  const base = task?.total ?? (recovery ? health : ctx.stamina)
  if (base === null || (owner && !recovery) || state.recoveryLocked || recovery !== state.defeated) return null
  const name = recovery ? 'Defeat Recovery' : 'Action Points',
    skill = recovery ? 'Health' : 'Stamina'
  const r = evaluateRoll({ raw: Number(val), mode }, Math.max(0, base + mod), state, skill)
  const bad = r.crit && !r.ok,
    damage = r.crit && r.ok ? Math.max(0, state.damage - r.deg) : state.damage,
    back = r.crit && r.ok && threshold !== null && damage < threshold
  const gain = apGain(r)
  const result = recovery ? (bad ? 'Removed from Combat' : back ? 'Recovered' : 'Remains Defeated') : '+' + gain + ' AP'
  async function confirm() {
    if (busy || !r.valid) return
    wait(true)
    try {
      if(task&&tracked) await tracked.send({type:'turn-task',action:'complete',id:tracked.actor.id,revision:ctx.revision,round:tracked.round,key:task.key,entry:{raw:Number(val),mode},difficulty:mod})
      else await ctx.onChange((play) => {
        const next = recordRoll(play, ctx.sheet, r, skill, owner, !recovery && bad ? 'Disadvantage' : undefined)
        return editEntity(next.play, owner?.id, (current) =>
          recovery
            ? { ...current, damage, defeated: !back, ...(bad ? { recoveryLocked: true as const } : {}) }
            : { ...current, ap: (current.ap ?? 0) + gain },
        )
      }, ctx.revision)
      playNotice(result,recordRoll(ctx.play,ctx.sheet,r,skill,owner).receipt,bad&&(recovery?'Recovery locked until combat ends':'Disadvantage on next Skill Roll'))
      show(false)
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to save roll.')
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <ActionButton
        icon="Die"
        className="roll-launch"
        label={'Roll for ' + name}
        onClick={() => {
          show(true)
          set('')
          fail('')
          change(0)
          choose('Ordinary')
        }}
      />
      {open && (
        <SheetDialog title={name} caption={(owner?.name ?? ctx.name) + ' · Start of Turn'} onClose={() => show(false)}>
          <section className="sheet-fields skill-use">
            {difficulty(mod, change)}
            <div className="roll-pair roll-total">
              {skill}
              <strong>{r.base}</strong>
            </div>
            <Dice r={r} mark={marks(ctx.sheet, owner ? ctx.play.root : state, owner ?? skill)} change={set} mode={choose} />
            {r.valid && (
              <div className="target-step">
                <div className="roll-pair">
                  <b>{result}</b>
                  <b>{recovery ? state.damage + ' → ' + damage : state.ap + ' → ' + ((state.ap ?? 0) + gain)}</b>
                </div>
                <small>
                  {recovery
                    ? 'Damage Value · Defeat Threshold ' + threshold
                    : 'Action Point Threshold ' + ctx.apCap + ' · Checked at the end of the turn'}
                </small>
                {bad && (
                  <small>
                    {recovery
                      ? 'Damage reduction and recovery are locked until combat ends.'
                      : 'Disadvantage on the next Skill Roll.'}
                  </small>
                )}
              </div>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="condition-actions">
              <button type="button" className="secondary-button" onClick={() => show(false)}>
                Cancel
              </button>
              <button type="button" disabled={!r.valid || busy} className="primary-button" onClick={confirm}>
                {recovery ? (bad ? 'Confirm Removal' : 'Confirm') : 'Add Action Points'}
              </button>
            </div>
          </section>
        </SheetDialog>
      )}
    </>
  )
}
