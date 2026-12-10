import { isId } from '@mutts/core/domain/sheet-validation'
import type { Effect } from '@mutts/core/domain/play'
import type { PlayState } from '@mutts/core/domain/play'
import { emptyPlay } from '@mutts/core/domain/play'
import { conditionPin, coreConditions, refreshCondition } from '@mutts/core/library/official-rules'
import { effectDisplayName } from '@mutts/core/domain/bound-name'

export interface EnvironmentalZone {
  id: string
  name: string
  revision: number
  active: boolean
  coverage: number[]
  interactible: boolean
  effects: Effect[]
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
export function environmentalEffect(
  definition: string,
  magnitude: number,
  variable = '',
  target = '',
): Effect {
  const def = coreConditions.conditions.find((d) => d.id === definition)
  if (!def || !Number.isSafeInteger(magnitude) || magnitude < 1)
    throw new Error('Choose a condition and a positive whole Magnitude.')
  if (/\b[XZ]\b/.test(def.label) && !variable.trim()) throw new Error('Enter the condition binding.')
  return {
    id: crypto.randomUUID(),
    name: def.label,
    kind: def.kind,
    source: '',
    static: false,
    active: true,
    current: magnitude,
    baseline: null,
    catalog: { ...conditionPin, definitionId: def.id },
    ...(variable && { variable: variable.trim() }),
    ...(target && { target }),
    ...(def.automation && { automation: def.automation }),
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
// Foundry native Actor JSON carries the zone definition. Encounter membership stays local.
export function exportZone(z: EnvironmentalZone) {
  return {
    name: z.name,
    type: 'environment',
    _stats: { coreVersion: '14.370', systemId: 'mutts' },
    prototypeToken: { actorLink: true },
    system: {
      interactible: z.interactible,
      coverage: Object.fromEntries(z.coverage.map((n) => [n, true])),
      members: {},
      conditions: Object.fromEntries(z.effects.map((e) => [e.id, e])),
    },
  }
}
export function importZone(raw: ReturnType<typeof exportZone>) {
  if (
    raw?.type !== 'environment' ||
    typeof raw.name !== 'string' ||
    !raw.name.trim() ||
    typeof raw.system?.interactible !== 'boolean' ||
    !raw.system.conditions ||
    !raw.system.coverage
  )
    throw new Error('Choose an Environmental Zone Actor JSON file.')
  const zone = newZone(raw.name)
  zone.coverage = [1, 2, 3, 4, 5].filter((n) => raw.system.coverage[n] === true)
  zone.interactible = raw.system.interactible
  zone.effects = Object.entries(raw.system.conditions).map(([id, e]) => {
    const effect = environmentalEffect(e.catalog?.definitionId ?? '', e.current, e.variable, e.target)
    return isId(id) ? { ...effect, id } : effect
  })
  if (
    new Set(zone.effects.map((e) => e.kind + '/' + effectDisplayName(e) + '/' + (e.target ?? ''))).size !==
    zone.effects.length
  )
    throw new Error('Duplicate environmental source.')
  return zone
}
