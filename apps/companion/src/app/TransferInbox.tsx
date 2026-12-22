import { useEffect, useRef, useState } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { transferPlan } from '@mutts/core/library/rewards'
import { coreReference } from '../library/core'
import { holderCopy, scope } from '../library/transfer'
import { authorizeTransfer, settleTransfer } from '../storage/transfer'
import type { Command, View } from '../shared/model'
import type { Ticket } from '../shared/transfers'
import { Bundle, Keep, TransferDialog } from './TransferSkill'

type Props = {
  view: View
  send: (command: Command) => Promise<void>
  saved: (id: string) => Character | undefined
  updateLibrary: (rows: Character[]) => void
}
export function TransferInbox(props: Props) {
  const { view, updateLibrary } = props
  const [hidden, hide] = useState<string[]>([])
  const [failure, report] = useState('')
  const seen = useRef(new Set<string>())
  const mine = (view.transfers ?? []).filter((t) => view.owned.includes(t.id) || view.owned.includes(t.to))
  useEffect(() => {
    for (const event of view.transfers ?? []) {
      if (
        event.status === 'pending' ||
        seen.current.has(event.ticket) ||
        (!view.owned.includes(event.id) && !view.owned.includes(event.to))
      )
        continue
      seen.current.add(event.ticket)
      void settleTransfer(event)
        .then((rows) => {
          if (rows.length) updateLibrary(rows)
        })
        .catch((e) => report(e.message))
    }
  }, [view.transfers, view.owned, updateLibrary])
  const key = (t: Ticket) => t.ticket + t.status
  const event = mine.find(
    (t) => !hidden.includes(key(t)) && (t.status === 'pending' || !sessionStorage.getItem(key(t))),
  )
  const waiting = mine.filter((t) => t.status === 'pending')
  return (
    <>
      {failure && <p role="alert">{failure}</p>}
      {waiting.length > 0 && !event && (
        <button className="secondary-button" onClick={() => hide([])}>
          Transfer Requests ({waiting.length})
        </button>
      )}
      {event && (
        <Review
          key={key(event)}
          {...props}
          event={event}
          close={() => {
            if (event.status !== 'pending') sessionStorage.setItem(key(event), 'seen')
            hide([...hidden, key(event)])
          }}
        />
      )}
    </>
  )
}
function Review({ event: t, view, send, saved, close }: Props & { event: Ticket; close: () => void }) {
  const [keep, setKeep] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const source = view.actors.find((r) => r.id === t.id),
    to = view.actors.find((r) => r.id === t.to)
  const sender = view.owned.includes(t.id)
  const title =
    t.status === 'accepted'
      ? 'Transfer Complete'
      : t.status === 'declined'
        ? 'Transfer Declined'
        : t.status === 'withdrawn'
          ? 'Request Withdrawn'
          : sender
            ? 'Transfer Pending'
            : 'Transfer Request'
  const dialog = (body: React.ReactNode) => (
    <TransferDialog title={title} caption={t.fromName + ' → ' + t.toName} close={close}>
      {body}
    </TransferDialog>
  )
  if (t.status !== 'pending')
    return dialog(
      <>
        <strong className={t.status === 'accepted' ? 'reward-success' : ''}>{t.title}</strong>
        {t.status === 'accepted' && <small>{t.details}</small>}
        <p>
          {t.status === 'accepted'
            ? t.keep
              ? 'Library updates requested on both devices.'
              : 'Encounter copies updated. Library sheets are unchanged.'
            : 'No AP spent. Ownership is unchanged.'}
        </p>
        <footer>
          <button className="primary-button" onClick={close}>
            Done
          </button>
        </footer>
      </>,
    )
  const stale = !source || !to || t.revisions[0] !== source.revision || t.revisions[1] !== to.revision
  function preview() {
    if (stale)
      return <p role="alert">A participant changed. Decline or withdraw this request before starting a new transfer.</p>
    const a = scope(holderCopy(source), t.owner),
      b = scope(holderCopy(to), t.target)
    const pool = (t.recipientPays ? b : a).payments.find(
      (p) => p.parent === (t.parent ?? (t.recipientPays ? b : a).payments[0]?.parent),
    )
    return (
      <>
        <Bundle entries={transferPlan(coreReference, a.build.skills, t.skill, t.links).entries} state={a.state} />
        <b>
          Zone {source.position} · {pool?.name} pays 1 AP
        </b>
        {sender ? (
          <small>Waiting for {t.toName}. You keep the Skill until acceptance.</small>
        ) : (
          t.keep &&
          saved(t.to) && (
            <>
              <Keep checked={keep} change={setKeep} />
              <small>Both owners must agree. Otherwise this stays in the encounter.</small>
            </>
          )
        )}
      </>
    )
  }
  async function answer(value: 'accept' | 'decline' | 'withdraw') {
    setBusy(true)
    try {
      if (keep && value === 'accept') await authorizeTransfer(t.ticket, undefined, saved(t.to))
      await send({ type: 'answer-transfer', ticket: t.ticket, answer: value, keep })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return dialog(
    <>
      {preview()}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button disabled={busy} className="secondary-button" onClick={() => answer(sender ? 'withdraw' : 'decline')}>
          {sender ? 'Withdraw Request' : 'Decline'}
        </button>
        {!sender && (
          <button disabled={busy || stale} className="primary-button" onClick={() => answer('accept')}>
            Accept Transfer
          </button>
        )}
      </footer>
    </>,
  )
}
