// SRD 43 · Delay, Delayed N and Delayed N X. The approved removal rule keeps the
// former initiative slot, without adding a targetable combatant or a turn.
import type { CombatDeclaration, PaidSkillUse } from '@mutts/core/domain/play'
import type { Order, OrderActor } from './model.ts'
import { availableTarget } from '../library/combat-targets.ts'
import { position, side } from './movement.ts'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { linkLabel, reactionFinal, reactionTotals } from '@mutts/core/library/reactions'
import { outputKeys, outputName, previewUse, failDeferred, releaseDelayed } from '../library/fdos.ts'
import {removalFinal} from '../library/removal.ts'
import { removalTarget, releaseRemoval, type Picks } from '../library/removal-declaration.ts'
import type { Skill } from '@mutts/core/domain/sheet'
import { eligibility, interposed, reactionLinks, receipts } from './targets.ts'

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
    | {
        kind: 'skill'
        use: PaidSkillUse
        recipients: string[]
        indefinite?: boolean
        closed?: boolean
        effects?: { target: string; keys: string[]; failed: boolean }[]
        outcomes?: { success: string[]; failure: string[] }
        fn?: 'Reaction' | 'Action' | 'Expertise'
        side?: 'Character' | 'Enemy'
        zone?: number
      }
    | { kind: 'effect'; scheduled: NonNullable<CombatDeclaration['scheduled']>[number]; cumulative: boolean }
  )

export function compareSlots(a: Slot, b: Slot) {
  return b.initiative - a.initiative || b.stamina - a.stamina || a.tie - b.tie
}

export type FormerSkill = Extract<FormerDelay, { kind: 'skill' }>

function outstanding(use: PaidSkillUse) {
  // Declared targets include completed recipients. Only fall back to
  // that list on receipts without a resolution queue.
  const remove = use.removal?.pending?.map((p) => p.target) ?? use.removal?.targets
  return use.combat || remove
    ? [...new Set([...(use.combat?.remaining ?? []), ...(remove ?? [])])]
    : (use.declared ?? [])
}

// The frozen receipt already contains the IDs, including on older saves.
// Preserve the original labels and never rebind a missing target by name.
export function formerRecipients(room: Order, item: Extract<FormerDelay, { kind: 'skill' }>) {
  const active: string[] = [],
    unavailable: string[] = [],
    unavailableIds: string[] = [],
    ids: string[] = []
  outstanding(item.use).forEach((key, index) => {
    const [id, child] = key.split('/')
    const present =
      room.actors.some((a) => a.id === id && availableTarget(a, child)) ||
      room.zones?.some((z) => z.id === id && z.active && z.interactible)
    if (present) ids.push(key)
    else unavailableIds.push(key)
    ;(present ? active : unavailable).push(item.recipients[index] ?? 'Unavailable')
  })
  return { active, unavailable, ids, unavailableIds }
}

export function formerResults(room: Order, item: FormerSkill) {
  const { use, source } = item
  const { roll } = use
  const recipients = formerRecipients(room, item)
  const links = reactionLinks(room.actors, use, source)
  return recipients.ids.flatMap((id, i) => {
    const { opposing, support } = reactionTotals(links, id)
    const degrees = roll?.degrees ?? 0
    const fdos = (roll?.weak && degrees > 0 ? Math.ceil(degrees / 2) : degrees) + support - opposing
    const final = reactionFinal(fdos, roll)
    const success = final >= 0 && !(roll?.choice && roll.degrees < 0)
    const name = recipients.active[i]
    const [root, child] = id.split('/')
    const sheet = room.actors.find((a) => a.id === root)
    const owner = sheet?.sheet?.skills.find((s) => s.id === child)
    const effects: {
      key: string
      label: string
      keys: string[]
      final: number
      success: boolean
      missing?: boolean
      link?: number
    }[] = []
    if (sheet?.sheet && use.combat?.remaining.includes(id)) {
      const target = { key: id, name, sheet, owner: owner?.function === 'Independent' ? owner : undefined }
      const preview = previewUse(use, target, source, { target: id, mode: 'apply', fdos, bindings: {} })
      for (const { row } of preview.results)
        effects.push({
          key: row.effect.id,
          label: outputName(row.effect),
          keys: outputKeys(use.combat, row.effect, use.eventTags),
          final: row.fdos,
          success: !row.failed,
        })
      if (preview.final)
        effects.push({
          key: 'move',
          label: 'Move',
          keys: ['move'],
          final: preview.final.fdos,
          success: !preview.final.failed,
        })
      const link = linkLabel(use.eventTags)
      if (link)
        effects.push({
          key: 'link',
          link: preview.link,
          label: link,
          keys: use.eventTags!.filter((k) => ['defend', 'oppose', 'support'].includes(k)),
          final:preview.link,
          success:preview.link>=0 && !(roll?.choice && roll.degrees<0),
        })
    }
    // Interpose can change the recipient but never the declared group.
    if (use.removal?.targets.includes(id)) {
      const target = removalTarget(id,use.removal,room.actors,room.zones??[])
      const groups = target?.groups??[]
      const picks = use.removal.pending?.filter((p) => p.target === id)
      for (const pick of picks ?? [undefined]) {
        const removal=pick&&target?removalFinal(use,target.effects,pick.group,id===source,fdos):final
        const missing = pick ? !groups.some((g) => g.key === pick.group) : !groups.length
        effects.push({
          key: 'remove/' + (pick?.group ?? ''),
          label: pick ? 'Remove ' + pick.name : use.removal.label,
          keys: (use.eventTags ?? []).filter((k) => k.startsWith('remove')),
          final:removal,
          success: removal>=0 && !(roll?.choice && roll.degrees<0) && !missing,
          missing,
        })
      }
    }
    if (!effects.length)
      effects.push({ key: 'skill', label: 'Skill', keys: use.eventTags ?? [], final, success })
    return effects.map((e) => ({
      ...e,
      id,
      key: JSON.stringify([id, e.key]),
      name: effects.length > 1 ? name + ' · ' + e.label : name,
    }))
  })
}

export function formerDelays(room: Order, actor: OrderActor, stamina: number, owner?: string): FormerDelay[] {
  if (!room.turn || !actor.play) return []
  const slot = {
    initiative: actor.initiative,
    stamina,
    tie: actor.tie,
    surprise: actor.surprise,
    counted: actor.review?.round ?? 0,
  }
  const rows: FormerDelay[] = []
  for (const { use: paid, source, label } of receipts([actor], false)) {
    if (owner && source !== actor.id + '/' + owner) continue
    const use = interposed(room.actors, paid, source)
    const base = { ...slot, source, label, useId: use.useId }
    const timing = use.dueWhen ?? use.removal?.delay?.when ?? use.combat?.delay?.when
    const turns = timing?.match(/^start of your turn after (\d+) turn/i)
    const last = Math.max(slot.counted, room.round - 1, actor.surprise ? 1 : 2)
    const indefinite = !turns && !!(use.combat?.delay || use.removal?.delay)
    if (!use.result && (turns || indefinite || timing === 'Indefinitely')) {
      const ownerId = source.split('/')[1]
      const owner = actor.sheet?.skills.find((s) => s.id === ownerId && s.function === 'Independent')
      const origin = availableSkills(
        actor.sheet?.skills ?? [],
        owner?.function === 'Independent' ? owner : undefined,
      ).find((s) => s.id === use.id)
      const fn =
        origin?.function === 'Reaction' || origin?.function === 'Expertise' ? origin.function : 'Action'
      const left = !turns
        ? 0
        : (use.turnsLeft ??
          Math.max(0, Math.max(use.round ?? room.round, actor.surprise ? 1 : 2) + Number(turns[1]) - last))
      const recipients = formerLabels(room, use)
      rows.push({
        ...base,
        key: crypto.randomUUID(),
        kind: 'skill',
        left,
        use,
        recipients,
        fn,
        indefinite,
        side: side(actor),
        zone: position(actor, ownerId),
      })
    }
    for (const scheduled of use.combat?.scheduled ?? []) {
      const left = scheduled.turnsLeft ?? Math.max(0, scheduled.round - last)
      rows.push({
        ...base,
        key: scheduled.id,
        kind: 'effect',
        scheduled,
        left,
        cumulative: !!use.combat?.cumulative?.includes(scheduled.effect.id),
      })
    }
  }
  return rows
}

// Keep the encounter queue with the current turn review. Local IndexedDB and
// hosted roster deltas both persist this review separately from sheet data.
export function handOffDelays(
  room: Order,
  previous: OrderActor | undefined,
  round: number,
  nextSlot: Slot | undefined,
  added: FormerDelay[] = [],
) {
  const next = room.actors.find((a) => a.id === room.turn) ?? room.actors[0]
  if (!next) {
    // Shared Combat outlives the last roster row. The next add restores
    // these receipts before Initiative is set, without advancing the clock.
    const waiting = [...added, ...previous?.review?.former ?? []]
    if (waiting.length) room.waitingDelays = waiting
    return
  }
  // During an Initiative gap the queue may be on any surviving roster row.
  // Include a departing holder even after it has been removed from the roster.
  const holders = new Set(room.actors)
  if (previous) holders.add(previous)
  const queue = [...added]
  for (const holder of holders) {
    if (!holder.review?.former?.length) continue
    queue.push(...holder.review.former)
    if (holder !== next) {
      holder.review = { ...holder.review, former: undefined }
      holder.revision++
    }
  }
  if (!queue.length) return
  const former = queue.map((item) => {
    let { counted, left } = item
    // At rollover cross the end of the previous round, then the slots
    // before the new first actor. Reordering cannot count a slot twice.
    for (let r = round; r <= room.round && left > 0; r++) {
      if (r <= counted || r < 2 || (r === 2 && !item.surprise)) continue
      if (r === room.round && (!nextSlot || compareSlots(item, nextSlot) > 0)) continue
      counted = r
      left--
    }
    const next = { ...item, counted, left }
    if (next.kind === 'skill' && !left && !next.indefinite) {
      const delay = next.use.removal?.delay ?? next.use.combat?.delay
      if (delay && !delay.deferred) return releaseFormer(room, next, { targets: [] })
    }
    return next
  })
  // A single handoff can cross the last slot of one round and the first of the next.
  former.sort((a, b) => a.counted - b.counted || compareSlots(a, b))
  next.review = { ...next.review, former }
  next.revision++
}

export function dueFormer(a: OrderActor) {
  return a.review?.former?.filter((d) => !d.left && !(d.kind === 'skill' && d.indefinite)) ?? []
}

// A GM releases the original receipt. No temporary combatant, new roll or second payment.
export type FormerChoices = { reactionRole?:PaidSkillUse['reactionRole']; targets: string[]; picks?: Picks; compulsion?: string }
export function formerRules(room: Order, item: FormerSkill) {
  const { use, source, fn, side, zone } = item
  const skill: Skill = {
    id: use.id,
    name: item.label,
    function: fn ?? 'Action',
    total: null,
    description: '',
    buildPoints: null,
    tags: use.deferredTags ?? [],
  }
  return eligibility(skill, room.actors, source, false, use.reactionTrigger, room.zones, true, {
    source: { key: source, side, zone },
    removal: use.removal,
  })
}

function formerLabels(room: Order, use: PaidSkillUse) {
  return outstanding(use).map((key) => {
    const [id, child] = key.split('/')
    const target = room.actors.find((a) => a.id === id)
    const name =
      (child ? target?.sheet?.skills.find((s) => s.id === child)?.name : target?.name) ??
      room.zones?.find((z) => z.id === id)?.name ??
      'Unavailable'
    const picks = use.removal?.pending?.filter((p) => p.target === key).map((p) => p.name)
    return picks?.length ? name + ' · ' + picks.join(', ') : name
  })
}

export function releaseFormer(room: Order, item: FormerSkill, choices: FormerChoices): FormerSkill {
  const { source } = item
  let use=item.use
  const delay = use.removal?.delay ?? use.combat?.delay
  const { targets, picks = [], compulsion } = choices
  if (!delay || !Array.isArray(targets) || (!delay.deferred && targets.length))
    throw new Error('Review the delayed Skill.')
  const rules = formerRules(room, item)
  if (item.fn==='Expertise'){
    if(targets.length)throw new Error('Expertise Skills cannot target.')
    if(use.roll && use.useId)use={...use,expertise:true,declared:undefined}
  }else if (delay.deferred) {
    if (!rules.hasEligible && !targets.length)
      return { ...item, indefinite: false, use: failDeferred(use, room.round), recipients: [] }
    const problem = rules.problem(targets, true)
    if (problem) throw new Error(problem)
    const role=rules.roleFor(targets,choices.reactionRole)
    if(role)use={...use,reactionRole:role}
  }
  const next = use.removal
    ? releaseRemoval(
        { ...use, eventRound: room.round, ...(delay.deferred && { declared: targets }) },
        source,
        targets,
        picks,
        room.actors,
        room.zones ?? [],
        compulsion,
      )
    : releaseDelayed(
        use,
        source,
        targets,
        Array.from(rules.reasons.keys(), (key) => ({ key })),
        room.round,
        compulsion,
      )
  return {
    ...item,
    indefinite: false,
    use: next,
    recipients: delay.deferred ? formerLabels(room, next) : item.recipients,
  }
}

export function currentFormer(room: Order, item: FormerSkill): FormerSkill {
  const use = interposed(room.actors, item.use, item.source)
  return use === item.use ? item : { ...item, use, recipients: formerLabels(room, use) }
}
