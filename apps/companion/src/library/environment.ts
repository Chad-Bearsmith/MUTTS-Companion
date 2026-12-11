import type { BackupZone } from '@mutts/core/domain/backup'
import type { Effect } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'
import { emptyPlay } from '@mutts/core/domain/play'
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
): PlayState {
  const effects = occupied(zones, position).flatMap((z) =>
    z.effects.map((source) => {
      const effect = { ...source, id: 'environment/' + z.id + '/' + source.id, source: z.name }
      refreshCondition(effect)
      return effect
    }),
  )
  return {
    ...play,
    root: { ...play.root, effects: [...play.root.effects.filter((e) => !projected(e)), ...effects] },
  }
}
