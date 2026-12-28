// SRD · Delayed N and Delayed N X. The approved removal rule keeps the
// former initiative slot, without adding a targetable combatant or a turn.
import type { CombatDeclaration, PaidSkillUse } from '@mutts/core/domain/play'
import type { Order, OrderActor } from './model.ts'
import { availableTarget } from '../library/combat-targets.ts'
import { interposed, receipts } from './targets.ts'

type Slot = { initiative: number; stamina: number; tie: number }
export type FormerDelay = Slot & {
  key: string
  label: string
  surprise: boolean
  counted: number
  left: number
  source: string
  useId?: string
} & (
  | { kind: 'skill'; use: PaidSkillUse; recipients: string[] }
  | { kind: 'effect'; scheduled: NonNullable<CombatDeclaration['scheduled']>[number]; cumulative: boolean }
)

export function compareSlots(a: Slot, b: Slot) {
  return b.initiative - a.initiative || b.stamina - a.stamina || a.tie - b.tie
}

function outstanding(use: PaidSkillUse) {
  // Declared targets include completed recipients. Only fall back to
  // that list on receipts without a resolution queue.
  const remove = use.removal?.pending?.map(p => p.target) ?? use.removal?.targets
  return use.combat || remove
    ? [...new Set([...(use.combat?.remaining ?? []), ...remove ?? []])]
    : use.declared ?? []
}

// The frozen receipt already contains the IDs, including on older saves.
// Preserve the original labels and never rebind a missing target by name.
export function formerRecipients(room: Order, item: Extract<FormerDelay,{kind:'skill'}>) {
  const active: string[] = [], unavailable: string[] = [], ids: string[] = []
  outstanding(item.use).forEach((key,index) => {
    const [id,child] = key.split('/')
    const present = room.actors.some(a => a.id === id && availableTarget(a,child)) ||
      room.zones?.some(z => z.id === id && z.active && z.interactible)
    if (present) ids.push(key)
    ;(present ? active : unavailable).push(item.recipients[index] ?? 'Unavailable')
  })
  return {active, unavailable, ids}
}

export function formerDelays(room: Order, actor: OrderActor, stamina: number): FormerDelay[] {
  if (!room.turn || !actor.play) return []
  const slot = { initiative:actor.initiative, stamina, tie:actor.tie, surprise:actor.surprise,
    counted:actor.review?.round ?? 0 }
  const name = (key: string) => {
    const [id, child] = key.split('/')
    const target = room.actors.find(a => a.id === id)
    return (child ? target?.sheet?.skills.find(s => s.id === child)?.name : target?.name)
      ?? room.zones?.find(z => z.id === id)?.name ?? 'Unavailable'
  }
  const rows: FormerDelay[] = []
  for (const {use:paid, source, label} of receipts([actor])) {
    const use = interposed(room.actors, paid, source)
    const base = {...slot, source, label, useId:use.useId}
    const timing = use.dueWhen ?? use.removal?.delay?.when ?? use.combat?.delay?.when
    const turns = timing?.match(/^start of your turn after (\d+) turn/i)
    const last = Math.max(slot.counted, room.round - 1, actor.surprise ? 1 : 2)
    if (!use.result && turns) {
      const left = use.turnsLeft ?? Math.max(0, Math.max(use.round ?? room.round, actor.surprise ? 1 : 2) + Number(turns[1]) - last)
      const targets = outstanding(use)
      const recipients = targets.map(key => {
        const picks = use.removal?.pending?.filter(p => p.target === key).map(p => p.name)
        return picks?.length ? name(key)+' · '+picks.join(', ') : name(key)
      })
      rows.push({...base, key:crypto.randomUUID(), kind:'skill', left, use, recipients})
    }
    for (const scheduled of use.combat?.scheduled ?? []) {
      const left = scheduled.turnsLeft ?? Math.max(0, scheduled.round - last)
      rows.push({...base, key:scheduled.id, kind:'effect', scheduled, left,
        cumulative:!!use.combat?.cumulative?.includes(scheduled.effect.id)})
    }
  }
  return rows
}

// Keep the encounter queue with the current turn review. Local IndexedDB and
// hosted roster deltas both persist this review separately from sheet data.
export function handOffDelays(room: Order, previous: OrderActor | undefined, round: number,
  nextSlot: Slot | undefined, added: FormerDelay[] = []) {
  const next = room.actors.find(a => a.id === room.turn) ?? room.actors[0]
  if (!next) return
  const queue = [...(previous?.review?.former ?? []), ...added]
  if (!queue.length) return
  if (previous && previous !== next && previous.review?.former) {
    previous.review = {...previous.review, former:undefined}
    previous.revision++
  }
  const former = queue.map(item => {
    let { counted, left } = item
    // At rollover cross the end of the previous round, then the slots
    // before the new first actor. Reordering cannot count a slot twice.
    for (let r = round; r <= room.round && left > 0; r++) {
      if (r <= counted || r < 2 || (r === 2 && !item.surprise)) continue
      if (r === room.round && (!nextSlot || compareSlots(item, nextSlot) > 0)) continue
      counted = r
      left--
    }
    return {...item, counted, left}
  })
  // A single handoff can cross the last slot of one round and the first of the next.
  former.sort((a,b) => a.counted - b.counted || compareSlots(a,b))
  next.review = {...next.review, former}
  next.revision++
}

export function dueFormer(a: OrderActor) {
  return a.review?.former?.filter(d => !d.left) ?? []
}
