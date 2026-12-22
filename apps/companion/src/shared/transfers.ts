import { counterText } from '@mutts/core/library/rewards'
import { exchange, holderCopy, scope, type Offer, type Parcel } from '../library/transfer.ts'
import { applyPlayChange } from '../storage/characters.ts'
import { isId } from '@mutts/core/domain/sheet-validation'
import type { Room } from './model.ts'

export type Ticket = Offer & {
  ticket: string
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn'
  parcel?: Parcel
  fromName: string
  toName: string
  title: string
  details: string
  revisions: number[]
}
export type TransferCommand =
  | ({ type: 'transfer'; ticket?: string } & Offer)
  | { type: 'answer-transfer'; ticket: string; answer: 'accept' | 'decline' | 'withdraw'; keep?: boolean }

export function processTransfer(room: Room, key: string, cmd: TransferCommand) {
  const list = room.transfers ?? []
  const prior =
    cmd.type === 'answer-transfer' ? list.find((t) => t.ticket === cmd.ticket && t.status === 'pending') : undefined
  const gm = key === room.gmKey
  if (cmd.type === 'answer-transfer') {
    if (!prior || !['accept', 'decline', 'withdraw'].includes(cmd.answer)) throw new Error('This request is closed.')
    const withdraw = cmd.answer === 'withdraw'
    if (!gm && room.owners[withdraw ? prior.id : prior.to] !== key)
      throw new Error('Only the appropriate owner or GM can respond.')
    if (cmd.answer !== 'accept') {
      room.transfers = list.map((t) => (t === prior ? { ...prior, status: withdraw ? 'withdrawn' : 'declined' } : t))
      return
    }
  }
  const offer = cmd.type === 'transfer' ? cmd : prior!
  const { id, to, skill, owner, target, recipientPays, parent, links } = offer
  const a = room.actors.find((r) => r.id === id),
    b = room.actors.find((r) => r.id === to)
  if (
    !a ||
    !b ||
    (!prior && room.owners[id] !== key && !gm) ||
    typeof recipientPays !== 'boolean' ||
    (parent !== undefined && typeof parent !== 'boolean') ||
    !isId(skill) ||
    (owner !== undefined && !isId(owner)) ||
    (target !== undefined && !isId(target)) ||
    (links !== undefined &&
      (!links || typeof links !== 'object' || !Object.entries(links).every(([k, v]) => isId(k) && isId(v))))
  )
    throw new Error('Check transfer ownership and selections.')
  const ticket = cmd.ticket ?? crypto.randomUUID()
  if (!isId(ticket) || (!prior && list.some((t) => t.ticket === ticket)))
    throw new Error('This transfer was already submitted.')
  if (prior && (prior.revisions[0] !== a.revision || prior.revisions[1] !== b.revision))
    throw new Error('A participant changed. Decline this request and review a new transfer.')
  if (!prior && list.some((t) => t.status === 'pending' && t.id === id && t.skill === skill))
    throw new Error('A transfer is already pending.')
  const { left, right, parcel } = exchange(a, b, skill, true, recipientPays, offer)
  const pending = !prior && room.owners[to] !== key && (!gm || room.owners[id] === key)
  const keep =
    offer.keep === true &&
    cmd.keep === true &&
    !!room.sources?.[id] &&
    !!room.sources[to] &&
    (prior ? room.owners[to] === key : room.owners[id] === key && (pending || room.owners[to] === key))
  const label = (row: typeof a, child?: string) => row.sheet?.skills.find((s) => s.id === child)?.name ?? row.name
  const src = scope(holderCopy(a), owner)
  const paying = recipientPays ? scope(holderCopy(b), target) : src
  const pool = paying.payments.find((p) => p.parent === (parent ?? paying.payments[0]?.parent))!
  const details = [
    counterText(src.state, parcel.entries[0]),
    ...parcel.entries.slice(1).map((s) => 'Attached · ' + s.name),
    pool.name + ' · ' + pool.state.ap + ' → ' + (pool.state.ap! - 1) + ' AP',
  ]
    .filter(Boolean)
    .join(' · ')
  const result: Ticket = {
    id,
    to,
    skill,
    owner,
    target,
    parent,
    links,
    recipientPays,
    ticket,
    keep,
    details,
    status: pending ? 'pending' : 'accepted',
    title: parcel.entries[0].name,
    fromName: label(a, owner),
    toName: label(b, target),
    revisions: [a.revision, b.revision],
    ...(keep && !pending && { parcel }),
  }
  if (!pending) {
    for (const row of new Set([left, right])) row.play = applyPlayChange(row.play, row.sheet, (p) => p, true)
    Object.assign(a, left)
    Object.assign(b, right)
    for (const s of parcel.entries) delete a.targets[(owner ?? 'root') + '/' + s.id]
  }
  room.transfers = [
    ...list.filter((t) => t !== prior && (t.status === 'pending' || t.parcel || list.indexOf(t) >= list.length - 20)),
    result,
  ]
}
