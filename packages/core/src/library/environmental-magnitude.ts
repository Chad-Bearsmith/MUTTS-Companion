import type { Effect } from '../domain/play.ts'
import { groupMagnitude, isEffectActive } from './skill-totals.ts'

// Environmental Effects → Environmental Zones. Only projections have zoneMagnitude.
// Always start from the zone so re-evaluating a Passive never compounds a modifier.
type Projection = Effect & { zoneMagnitude?: number }
const definition = (e: Effect) => e.catalog?.packId === 'mutts.conditions' ? e.catalog.definitionId : undefined

export function environmentalMagnitude(source: Projection, effects: readonly Effect[], active = isEffectActive) {
  function amount(id: string) {
    return BigInt(groupMagnitude(effects.filter(e => definition(e) === id && active(e))))
  }
  let value = BigInt(source.zoneMagnitude ?? source.current)
  if (source.kind === 'Bane') {
    value += amount('condition.bane.amplify-environmental-bane') - amount('condition.boon.reduce-environmental-bane')
    if (definition(source) === 'condition.bane.fatigue')
      value += amount('condition.bane.amplify-fatigue') - amount('condition.boon.reduce-fatigue')
  } else {
    value += amount('condition.boon.amplify-environmental-boon') - amount('condition.bane.reduce-environmental-boon')
  }
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Environmental Magnitude out of range.')
  return value <= 0n ? 0 : Number(value)
}

export function adjustedZoneEffects(effects: Effect[]): Effect[] {
  const projected = (e: Projection) => e.zoneMagnitude !== undefined
  if (!effects.some(projected)) return effects
  // A zone can itself supply Amplify Fatigue or Reduce Fatigue.
  const first = effects.map(e => projected(e) && definition(e) !== 'condition.bane.fatigue'
    ? { ...e, current: environmentalMagnitude(e, effects) } : e)
  return first.map(e => projected(e) && definition(e) === 'condition.bane.fatigue'
    ? { ...e, current: environmentalMagnitude(e, first) } : e)
}

export function zoneMagnitudeLabel(e: Projection) {
  return e.zoneMagnitude !== undefined && e.zoneMagnitude !== e.current ? e.zoneMagnitude + ' → ' + e.current : String(e.current)
}
