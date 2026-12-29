import { resolveCorePlay } from '@mutts/core/library/official-play'
import type { Positioned } from '../shared/movement.ts'
import { allowedInZone } from '@mutts/core/domain/environment'
import { adjustedZoneEffects } from '@mutts/core/library/environmental-magnitude'
import type { BackupZone } from '@mutts/core/domain/backup'
import type { Effect } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'
import { emptyEntityPlay, emptyPlay } from '@mutts/core/domain/play'
import { refreshCondition } from '@mutts/core/library/official-rules'
import { createEnvironmentalEffect } from '@mutts/core/library/environment-exchange'

export function environmentalEffect(definition: string, magnitude: number, variable = '', target = '') {
  return createEnvironmentalEffect(crypto.randomUUID(), definition, magnitude, variable, target)
}

export interface EnvironmentalZone extends BackupZone {
  revision: number
  active: boolean
}

export function newZone(name: string): EnvironmentalZone {
  return {
    id: crypto.randomUUID(),
    name: name.trim(),
    revision: 0,
    active: true,
    coverage: [],
    interactible: false,
    effects: [],
  }
}
export const projected = (e: Effect) => e.id.startsWith('environment/')
export function occupied(zones: EnvironmentalZone[], position?: number) {
  return zones.filter((z) => z.active && position !== undefined && z.coverage.includes(position))
}
export function zonePlay(
  play: PlayState = emptyPlay(),
  zones: EnvironmentalZone[],
  position?: number,
  children?:Record<string,number|null>,
): PlayState {
  function project(state: PlayState["root"], at?:number){
  const effects = occupied(zones, at).flatMap((z) =>
    z.effects.filter(e => allowedInZone(e.catalog?.definitionId ?? '')).map((source) => {
      const effect = { ...source, zoneMagnitude: source.current, id: 'environment/' + z.id + '/' + source.id, source: z.name }
      refreshCondition(effect)
      return effect
    }),
  )
  return {...state,effects:adjustedZoneEffects([...state.effects.filter(e=>!projected(e)),...effects])}
  }
  return {
    ...play,
    root:project(play.root,position),
    independent:play.independent.map(x=>({...x,state:project(x.state,children?.[x.id]===null?undefined:children?.[x.id]??position)})),
  }
}

// Rebuild suppression and dependent Passives after replacing Zone sources.
// Passing no Zones produces the personal state for persistence.
export function combatProjection(actor: Positioned, zones: EnvironmentalZone[] = []) {
  let personal = actor.play ?? emptyPlay()
  const children = actor.review?.children
  // A newly deployed Independent may not have personal counters or effects yet.
  if (actor.sheet && zones.length) {
    const missing = actor.sheet.skills.flatMap(s => {
      if (s.function !== 'Independent' || children?.[s.id] === null ||
        personal.independent.some(i => i.id === s.id) ||
        !occupied(zones, children?.[s.id] ?? actor.position).length) return []
      return [{ id: s.id, state: emptyEntityPlay(null) }]
    })
    if (missing.length) personal = { ...personal, independent: [...personal.independent, ...missing] }
  }
  const play = zonePlay(personal, zones, actor.position, children)
  return actor.sheet ? resolveCorePlay(play, actor.sheet) : play
}
