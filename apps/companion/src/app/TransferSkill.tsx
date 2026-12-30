import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Skill } from '@mutts/core/domain/sheet'
import type { EntityPlay } from '@mutts/core/domain/play'
import { skillCost } from '@mutts/core/library/build-cost'
import { skillBase } from '@mutts/core/library/skill-totals'
import { counterText, transferPlan } from '@mutts/core/library/rewards'
import { coreReference } from '../library/core'
import { holderCopy, scope, take, transferZone, type Transfer, type Holder } from '../library/transfer'
import { SheetIcon } from './SheetIcon'
import './transfer.css'

export function TransferDialog({
  caption,
  title,
  close,
  children,
}: {
  caption: string
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return createPortal(
    <dialog ref={ref} className="session-dialog reward-dialog" aria-label={title} onCancel={close}>
      <header>
        <div>
          <small>{caption}</small>
          <h2>{title}</h2>
        </div>
        <button type="button" className="secondary-button" aria-label="Close" onClick={close}>
          <SheetIcon name="Close" />
        </button>
      </header>
      {children}
    </dialog>,
    document.body,
  )
}
export function Bundle({ entries, state }: { entries: Skill[]; state: EntityPlay }) {
  const [root, ...attached] = entries
  const base = skillBase(root, skillCost(coreReference, root))
  const count = state.trackers.find((t) => t.skillId === root.id && t.automatic)
  return (
    <div className="reward-bundle">
      <div>
        <div>
          <strong>{root.name}</strong>
          <small>
            {root.function} · {root.function === 'Passive' ? 'Static Magnitude' : 'Skill Total'}{' '}
            {base.total ?? base.magnitude ?? '—'}
          </small>
        </div>
        {count && (
          <div>
            <b>{counterText(state, root)}</b>
            <span className="reward-meter" aria-hidden="true">
              {Array.from({ length: Math.min(10, count.resetTo ?? 0) }, (_, i) => (
                <i key={i} className={i < count.count ? 'remaining' : ''} />
              ))}
            </span>
          </div>
        )}
      </div>
      {attached.map((s) => (
        <div key={s.id}>
          <b>
            <SheetIcon name="Attached" /> {s.name}
          </b>
          <small>{counterText(state, s) || 'Attached Skill'}</small>
        </div>
      ))}
    </div>
  )
}
export function Keep({ change, checked }: { change: (v: boolean) => void; checked: boolean }) {
  return (
    <div className="checkbox-row">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => change(e.target.checked)}
        aria-label="Keep on Library Sheets"
      />{' '}
      Keep on Library Sheets
    </div>
  )
}
type Props = { actor: Holder; owner?: string; skill: Skill; transfer: Transfer; combat: boolean; close: () => void }
export function TransferSkill({ actor, owner, skill, transfer, combat, close }: Props) {
  const [source] = useState(() => holderCopy(actor))
  const from = scope(source, owner)
  const [links, bind] = useState<Record<string, string>>({})
  const plan = transferPlan(coreReference, from.build.skills, skill.id, links)
  const zone = combat ? transferZone(actor, owner) : undefined
  const choices = transfer.roster.flatMap((r) => {
    if (!r.sheet || (combat && !zone)) return []
    const ids: (string | undefined)[] = [undefined]
    if (!plan.entries.some((s) => s.function === 'Independent'))
      for (const s of r.sheet.skills) if (s.function === 'Independent') ids.push(s.id)
    return ids
      .filter((id) => actor.id !== r.id || owner !== id)
      .filter((id) => !combat || transferZone(r, id) === zone)
      .map((id) => ({
        row: r,
        id,
        key: r.id + '/' + (id ?? ''),
        label: id ? r.name + ' · ' + r.sheet!.skills.find((s) => s.id === id)!.name : r.name,
      }))
  })
  const [recipient, select] = useState(choices[0]?.key)
  const dest = choices.find((r) => r.key === recipient)
  const to = dest && scope(holderCopy(dest.row), dest.id)
  const [pay, setPay] = useState(false),
    [parent, setParent] = useState<boolean>(),
    [keep, setKeep] = useState(false)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState<ReactNode>()
  const payer = pay ? to : from
  function preferred(person: typeof payer) {
    return person?.payments.find((p) => p.state.ap && !p.state.defeated) ?? person?.payments[0]
  }
  const pool = payer?.payments.find((p) => p.parent === parent) ?? preferred(payer)
  const request = dest && transfer.owned && !transfer.owned.includes(dest.row.id)
  const canKeep =
    combat &&
    dest &&
    (!actor.sourceId || actor.id === dest.row.id || actor.sourceId !== dest.row.sourceId) &&
    transfer.saved?.(actor.id) &&
    (request || transfer.saved?.(dest.row.id))
  const keepBoth = Boolean(canKeep && keep)
  let problem = plan.problem
  if (!plan.pending)
    try {
      take(holderCopy(source), skill.id, { owner, links })
    } catch (e) {
      problem = (e as Error).message
    }
  if (actor.revision !== source.revision) problem = 'This sheet changed. Reopen the transfer.'
  const summary = <Bundle entries={plan.entries} state={from.state} />
  if (result)
    return (
      <TransferDialog caption="Transfer Complete" title={skill.name} close={close}>
        {result}
      </TransferDialog>
    )
  async function submit() {
    if (!dest || !to || busy) return
    setBusy(true)
    setError('')
    try {
      await transfer.submit({
        id: actor.id,
        to: dest.row.id,
        skill: skill.id,
        owner,
        target: dest.id,
        recipientPays: pay,
        parent: pool?.parent,
        links,
        keep: keepBoth,
      })
      if (transfer.owned) {
        close()
        return
      }
      setResult(
        <>
          <strong className="reward-success">✓ Transferred to {to.name}</strong>
          {summary}
          <p>
            {from.name} → {to.name} · {combat ? pool?.name + ' spent 1 AP' : 'No AP cost'}
          </p>
          <small>
            {!combat || keepBoth
              ? 'Saved to both library sheets.'
              : 'Encounter copies updated. Library sheets are unchanged.'}
          </small>
          <footer>
            <button className="primary-button" onClick={close}>
              Done
            </button>
          </footer>
        </>,
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <TransferDialog caption={from.name} title="Transfer Skill" close={close}>
      {summary}
      {plan.pick.map((s) => (
        <label key={s.id}>
          Which {skill.name} Owns {s.name}?
          <select value={links[s.id] ?? ''} onChange={(e) => bind({ ...links, [s.id]: e.target.value })}>
            <option value="">Choose a Skill</option>
            {plan.parents.map((p, i) => (
              <option key={p.id} value={p.id}>
                {p.name} #{i + 1} · {p.id === skill.id ? 'Transferring' : 'Staying'} {counterText(from.state, p)}
              </option>
            ))}
          </select>
        </label>
      ))}
      {problem ? (
        <p role="alert">{problem}</p>
      ) : !choices.length ? (
        <p>{combat ? 'Assign both participants to the same Combat Zone first.' : 'No other eligible sheets.'}</p>
      ) : (
        <>
          <label>
            <span>
              Recipient <small>{combat ? (zone ? 'Zone ' + zone + ' Only' : 'Unavailable') : 'Outside Combat'}</small>
            </span>
            <select
              aria-label="Recipient"
              value={recipient ?? ''}
              onChange={(e) => {
                select(e.target.value)
                setPay(false)
                setParent(undefined)
                setKeep(false)
              }}
            >
              {!dest && <option value="">Choose a Recipient</option>}
              {choices.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {combat && to && (
            <>
              <div>
                <b>Pay 1 AP</b>
                <div className="reward-payers">
                  {[from, to].map((person, i) => {
                    const selected = pay === !!i
                    const ap = person.state.defeated ? 0 : ((selected ? pool : preferred(person))?.state.ap ?? 0)
                    return (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={selected}
                        disabled={!ap && !person.payments.some((p) => p.state.ap)}
                        onClick={() => {
                          setPay(!!i)
                          setParent(undefined)
                        }}
                      >
                        <b>
                          {person.name}
                          {selected ? ' ✓' : ''}
                        </b>
                        <small>{ap ? ap + ' → ' + (ap - 1) + ' AP' : 'No AP Available'}</small>
                      </button>
                    )
                  })}
                </div>
              </div>
              {payer?.owner && payer.payments.length > 1 ? (
                <label>
                  AP Pool
                  <select value={String(pool?.parent)} onChange={(e) => setParent(e.target.value === 'true')}>
                    {payer.payments.map((p) => (
                      <option key={p.name + p.parent} value={String(p.parent)}>
                        {p.parent ? 'Parent' : 'Autonomous'} · {p.name} ({p.state.ap} AP)
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                payer?.owner && (
                  <small>{pool?.parent ? 'Parent AP · ' + pool.name : '[Self-Directed] uses its own AP.'}</small>
                )
              )}
              {canKeep && <Keep change={setKeep} checked={keep} />}
              <small>
                {keepBoth
                  ? request
                    ? 'Both owners must agree to update their saved sheets.'
                    : 'Also updates the saved sheets. AP stays in this encounter.'
                  : 'This transfer affects encounter copies only.'}
              </small>
            </>
          )}
          {!combat && <small>No AP cost. The transfer updates the saved sheets immediately.</small>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button className="secondary-button" onClick={close}>
          {problem ? 'Back to Sheet' : 'Cancel'}
        </button>
        {!problem && (
          <button
            className="primary-button"
            disabled={
              busy ||
              !dest ||
              plan.pending ||
              (combat && (!pool?.state.ap || pool.state.defeated || payer?.state.defeated))
            }
            onClick={submit}
          >
            {request ? 'Request Transfer' : 'Confirm Transfer'}
          </button>
        )}
      </footer>
    </TransferDialog>
  )
}
