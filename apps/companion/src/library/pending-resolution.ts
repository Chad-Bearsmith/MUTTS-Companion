import {absentEffects} from './fdos.ts'
import {heldEvent} from '../shared/responses.ts'
import {interposed} from '../shared/targets.ts'
import {availableTarget} from './combat-targets.ts'
import type { Character } from '@mutts/core/domain/character'
import type { PaidSkillUse, PlayState } from '@mutts/core/domain/play'
import { editEntity } from '@mutts/core/domain/play'
import type { EnvironmentalZone } from './environment.ts'
import { removalTarget } from './removal-declaration.ts'
import { removalReceipt } from './removal.ts'
import { replaceUse } from './skill-use.ts'

// Resolve only missing declarations, never substitute another target or spend a second payment.
export function settleUnavailable(play: PlayState, actors: Character[], zones: EnvironmentalZone[], actorId?:string) {
  let next = play
  for (const { id, state } of [{ id: undefined, state: play.root }, ...play.independent]) {
    for (const original of state.skillUses ?? []) {
      if (original.result || original.removal?.delay || original.combat?.delay) continue
      const round = original.eventRound ?? original.round
      const held = () => round && original.useId && heldEvent(actors,round,original.useId,zones)
      let use: PaidSkillUse = actorId ? interposed(actors,original,actorId+(id?'/'+id:'')) : original
      const rule = use.removal
      // Legacy declarations stored only the target, with no locked group list.
      if (rule && !rule.pending && !rule.delay) {
        for (const key of rule.targets) {
          if (!removalTarget(key, rule, actors, zones)?.groups.length && !held())
            use = removalReceipt(use, key, false, 'No Longer Available')
        }
      }
      if (rule?.pending) {
        for (const pick of rule.pending) {
          const row = removalTarget(pick.target, rule, actors, zones)
          if (row?.groups.some((g) => g.key === pick.group)) continue
          if (!row && held()) continue
          const redirected=use.redirects?.some(r=>r.to===pick.target)
          const line = (row?.name ?? 'Left Encounter') + ' · ' + pick.name + (redirected?' · Failed · Missing condition':' · No Longer Available')
          use = removalReceipt(use, pick.target, false, line, pick.group, undefined,true)
        }
      }
      if (use.combat) {
        const combat = use.combat
        const missing = combat.remaining.filter((key) => {
          const [actor, child] = key.split('/')
          const row = actors.find((a) => a.id === actor)
          return !row || !availableTarget(row,child)
        })
        if (missing.length && !held()) {
          const remaining = combat.remaining.filter((t) => !missing.includes(t))
          const resolved = [
            ...(combat.resolved ?? []),
            ...missing.map((key) => ({
              id: key,
              name: actors.find(a=>a.id===key)?.name ?? (key === 'table' ? 'At the Table' : 'Left Encounter'),
              summary: key === 'table' ? 'Resolved at the Table' : 'Left Encounter',
              mode: key === 'table' ? 'table' as const : 'apply' as const,
              ...(key !== 'table' && {success:false,failure:true,effects:absentEffects(use)}),
              opposing: 0,
              support: 0,
              fdos: 0,
            })),
          ]
          const history = [...combat.history, ...resolved.slice(-missing.length).map((s) => s.summary)]
          use = {
            ...use,
            combat: {
              ...combat,
              recipientOrder: combat.recipientOrder ?? combat.remaining,
              remaining,
              resolved,
              history,
            },
          }
          if (!remaining.length && !use.removal)
            use = { ...use, options: [], result: { title: 'Resolved', detail: history.join(' / ') } }
        }
      }
      if (use !== original) next = editEntity(next, id, (s) => replaceUse(s, use))
    }
  }
  return next
}
