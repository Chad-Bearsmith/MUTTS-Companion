import {deactivateRestricted} from '@mutts/core/library/activation'
import { editEntity, entityPlay } from '@mutts/core/domain/play'
import type { Effect, EntityPlay, PlayState } from '@mutts/core/domain/play'
import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { isEnemy } from '@mutts/core/domain/sheet-type'
import { skillCost } from '@mutts/core/library/build-cost'
import { findLinkedTag } from '@mutts/core/library/reference'
import { applyIncomingModifiers, conditionId, groupMagnitude, isEffectActive, modifiedTotal, sheetUniversalTotal, skillBase } from '@mutts/core/library/skill-totals'
import { conditionCatalogKey, conditionPin, coreReference, resolveCorePlay } from './core.ts'

const fatigueId = 'condition.bane.fatigue'
const missedRest = 'Going Without Rest'
function isFatigue(effect: Effect) {
  return effect.kind === 'Bane' && (effect.catalog ? effect.catalog.packId === conditionPin.packId &&
    effect.catalog.definitionId === fatigueId : effect.name.trim().toLowerCase() === 'fatigue')
}

// Resting and Going Without Rest, designer decisions R25 and R29.
function intervalEffects(state: EntityPlay, legacyId: string) {
  const prior = state.effects.find(e => isFatigue(e) && e.static && !e.automatic && (e.id === legacyId || e.source === missedRest))
  // Manual effects require UUIDs for Build saves and exchange. Repair the old
  // synthetic identifier when the player records the next missed Interval.
  const id = prior && prior.id !== legacyId ? prior.id : crypto.randomUUID()
  const receipt = applyIncomingModifiers({ id, kind: 'Bane', name: 'Fatigue', source: missedRest,
    active: true, static: true, current: 10, baseline: 10, catalog: { ...conditionPin, definitionId: fatigueId } }, state.effects)
  const modifier = (definition: string) => groupMagnitude(state.effects.filter(e => isEffectActive(e) && conditionId(e, conditionCatalogKey) === definition))
  const gain = Math.max(0, receipt.current + modifier('condition.bane.amplify-fatigue') - modifier('condition.boon.reduce-fatigue'))
  const before = prior?.baseline ?? prior?.current ?? 0
  const baseline = before + gain
  const current = (prior?.current ?? 0) + gain
  if (!Number.isSafeInteger(current) || !Number.isSafeInteger(baseline)) throw new Error('Fatigue exceeds the supported Magnitude.')
  return { effects: [...state.effects.filter(e => e !== prior), { ...receipt, current, baseline }], before, baseline, current }
}

export function downtimePlan(sheet: CharacterSheet, play: PlayState, name: string, rest: boolean) {
  if (isEnemy(sheet.sheetType)) throw new Error('Downtime requires a Character sheet.')
  const owners = [undefined, ...sheet.skills.filter(skill => skill.function === 'Independent')]
  let next = play
  const participants = owners.map(owner => {
    const id = owner?.id
    const state = entityPlay(play, id)
    const skipped = !!owner?.tags.some(tag => findLinkedTag(coreReference, tag)?.id === 'independent.reset')
    const interval = !rest && !skipped ? intervalEffects(state, 'downtime:missed-rest:' + (id ?? 'character')) : undefined
    if (!skipped) {
      const effects = interval?.effects ?? state.effects.filter(e => !isFatigue(e) || e.automatic)
        .map(e => isFatigue(e) ? { ...e, current: 0 } : e)
      next = editEntity(next, id, current => ({ ...current, effects }))
    }
    if(rest) next=editEntity(next,id,s=>deactivateRestricted([...sheet.skills,...(owner?.entity?.skills??[])],s))
    return { owner, name: owner?.name ?? name, id, damage: state.damage, skipped, interval,
      fatigue: groupMagnitude(state.effects.filter(e => isFatigue(e) && isEffectActive(e))) }
  })
  const projected = resolveCorePlay(next, sheet)
  const rows = participants.map(({ owner, ...row }) => {
    const base = owner ? skillBase(owner, skillCost(coreReference, owner), sheet).total : sheetUniversalTotal(sheet, 'health')
    const health = modifiedTotal(base, { id: 'health', universal: true, tags: owner?.tags }, entityPlay(projected, row.id).effects, conditionCatalogKey)
    return { ...row, health: health.total }
  })
  return { projected, rows }
}
