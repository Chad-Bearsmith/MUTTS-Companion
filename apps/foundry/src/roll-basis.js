// Pin the immutable part of an effect to the Skill cost. Critical choices,
// released targets, GM corrections and Reaction totals are resolved separately.
import { stableId } from './card-history.js'

export function rollBasis(roll) {
  const effects = roll.effects.map((effect) => {
    const fixed = { ...effect }
    if (roll.delay?.targets === 'later' && effect.action === 'condition.bane.compel-x') delete fixed.variable
    return fixed
  })
  return stableId(
    JSON.stringify([
      roll.roller,
      roll.skillId,
      roll.fn,
      roll.name,
      roll.sceneRevision,
      roll.die,
      roll.total,
      roll.mode,
      roll.critical,
      roll.degrees,
      roll.declaredDamageId,
      roll.resuscitate,
      roll.unreducable,
      roll.weak,
      roll.minimal,
      roll.triggerMessage,
      roll.automatic,
      roll.delay?.targets,
      effects,
    ]),
  )
}
