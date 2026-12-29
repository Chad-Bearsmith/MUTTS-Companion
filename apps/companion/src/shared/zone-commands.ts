import {availableTarget} from '../library/combat-targets.ts'
import type { ActivationChoice } from '@mutts/core/library/activation'
import { emptyPlay, entityPlay, editEntity } from '@mutts/core/domain/play'
import type { PaidSkillUse, PlayState } from '@mutts/core/domain/play'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { isCharacterArt, isId } from '@mutts/core/domain/sheet-validation'
import { coreReference, resolveCorePlay } from '../library/core.ts'
import { environmentalEffect, zonePlay, type EnvironmentalZone } from '../library/environment.ts'
import { conditionGroups } from '../library/condition-groups.ts'
import { reduceSources, removalFinal, removableGroups, removalReceipt } from '../library/removal.ts'
import { replaceUse } from '../library/skill-use.ts'
import type { Room, Participant } from './model.ts'

export type ZoneCommand =
  | { type: 'zone'; zone: EnvironmentalZone }
  | { type: 'position'; id: string; position: number | null; revision?: number; declaration?: ActivationChoice }
export type RemoveCommand = {
  type: 'resolve-removal'
  useId?:string
  id: string
  owner?: string
  skill: string
  target: string
  group: string
  fdos: number
  table: boolean
}
export function storeZone(room: Room, z: EnvironmentalZone) {
  const old = room.zones?.find((x) => x.id === z.id)
  if (
    !isId(z?.id) ||
    typeof z.name !== 'string' ||
    !z.name.trim() ||
    (z.art !== undefined && !isCharacterArt(z.art)) ||
    z.name.length > 300 ||
    typeof z.active !== 'boolean' ||
    typeof z.interactible !== 'boolean' ||
    z.revision !== (old?.revision ?? 0) ||
    !Array.isArray(z.coverage) ||
    !z.coverage.every((n) => Number.isInteger(n) && n >= 1 && n <= 5) ||
    !Array.isArray(z.effects) ||
    z.effects.length > 200
  )
    throw new Error('Review the zone definition.')
  const effects = z.effects.map((e) => {
    if (!isId(e.id)) throw new Error('Invalid zone source.')
    return {
      ...environmentalEffect(e.catalog?.definitionId ?? '', e.current, e.variable, e.target),
      id: e.id,
    }
  })
  if (
    conditionGroups(effects).length !== effects.length ||
    new Set(effects.map((e) => e.id)).size !== effects.length
  )
    throw new Error('Duplicate zone source.')
  room.zones = [
    ...(room.zones ?? []).filter((x) => x.id !== z.id),
    {
      id: z.id,
      name: z.name.trim(),
      ...(z.art && { art: z.art }),
      active: z.active,
      interactible: z.interactible,
      coverage: [...new Set(z.coverage)].sort(),
      effects,
      revision: z.revision + 1,
    },
  ]
}
export function resolveRemoval(
  room: Room,
  actor: Participant,
  use: PaidSkillUse,
  cmd: RemoveCommand,
  update: (a: Participant, f: (p: PlayState) => PlayState) => void,
) {
  const rule = use.removal
  if (!rule || use.result || typeof cmd.table !== 'boolean' || !Number.isSafeInteger(cmd.fdos))
    throw new Error('Review the pending Remove use.')
  if(cmd.table && rule.targets.length || rule.delay || (!cmd.table && rule.pending && !rule.pending.some(s=>s.target===cmd.target && s.group===cmd.group)))
    throw new Error('Choose an unresolved declaration.')
  let fdos=cmd.fdos
  let line = 'Handled at Table'
  if (!cmd.table) {
    if (rule.targets.length && !rule.targets.includes(cmd.target))
      throw new Error('Choose a declared target.')
    const self = actor.id + (cmd.owner ? '/' + cmd.owner : '')
    if ((use.range === 'self' && cmd.target !== self) || (use.range === 'others' && cmd.target === self))
      throw new Error('Check the Skill range.')
    const zone = room.zones?.find((z) => z.id === cmd.target && z.active && z.interactible)
    const [id, owner, ...extra] = cmd.target.split('/')
    const dest = room.actors.find((a) => a.id === id)
    const sub = owner && dest?.sheet?.skills.find((s) => s.id === owner)
    if (extra.length || (!zone && (!dest?.sheet||!availableTarget(dest,owner))) || (owner && (!sub || sub.function !== 'Independent')))
      throw new Error('Choose an available recipient.')
    const independent = sub && sub.function === 'Independent' ? sub : undefined
    const effects =
      zone?.effects ?? entityPlay(resolveCorePlay(dest!.play ?? emptyPlay(), dest!.sheet!), owner).effects
    const protectedIds = dest ? permanentSources(dest.sheet!, coreReference, independent) : new Set<string>()
    const group = removableGroups(effects, rule, protectedIds).find((g) => g.key === cmd.group)
    if (!group) throw new Error('Select a matching reducible source.')
    if(rule.pending)fdos=removalFinal(use,effects,group.key,self===cmd.target,cmd.fdos)
    const amount = Math.ceil(Math.max(0, fdos) / 5)
    const next = reduceSources(effects, group.key, amount, protectedIds)
    const after = conditionGroups(next).find((g) => g.key === group.key)?.magnitude ?? 0
    line =
      (zone?.name ?? dest!.name + (independent ? ' · ' + independent.name : '')) +
      ' · ' +
      group.name + ' · Final DoS ' + fdos +
      ' · ' +
      (fdos < 0 || (use.roll?.choice && use.roll.degrees<0) ? 'Failed · ' : '') +
      group.magnitude +
      ' → ' +
      after
    if (zone && amount)
      room.zones = room.zones!.map((z) =>
        z.id === zone.id ? { ...zone, effects: next, revision: z.revision + 1 } : z,
      )
    else if (dest && amount)
      update(dest, (p) =>
        editEntity(p, owner, (s) => ({
          ...s,
          effects: reduceSources(s.effects, group.key, amount, protectedIds),
        })),
      )
  }
  const next = removalReceipt(use, cmd.target, cmd.table, line, cmd.group, fdos)
  update(actor, (p) => editEntity(p, cmd.owner, (s) => replaceUse(s, next)))
}
export function projectedActor(actor: Participant, zones: EnvironmentalZone[]): Participant {
  return { ...actor, play: zonePlay(actor.play, zones, actor.position, actor.review?.children) }
}
