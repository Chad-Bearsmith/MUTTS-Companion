import {absentEffects} from './fdos.ts'
import {taskOutcome} from '@mutts/core/library/reactions'
import {committedResponse,heldEvent,responses} from '../shared/responses.ts'
import {interposed,reactionLinks} from '../shared/targets.ts'
import {availableTarget} from './combat-targets.ts'
import type { Character } from '@mutts/core/domain/character'
import type { PaidSkillUse, PlayState } from '@mutts/core/domain/play'
import { editEntity } from '@mutts/core/domain/play'
import type { EnvironmentalZone } from './environment.ts'
import { removalTarget } from './removal-declaration.ts'
import { removalReceipt } from './removal.ts'
import { replaceUse } from './skill-use.ts'

// SRD 50 · The roller is the sole Reaction recipient. There is no target
// selection or manual ruling about the outcome, even in Assisted mode.
export function resolveExpertise(use:PaidSkillUse, actors:Character[], source:string):PaidSkillUse {
  if(!use.expertise || !use.roll || use.result || use.combat?.delay)throw new Error('Review the pending Expertise roll.')
  const {success,degrees,support,opposing}=taskOutcome(use.roll,reactionLinks(actors,use,source),source)
  const detail=[support && 'Support +'+support,opposing && 'Opposition −'+opposing,degrees+' Final DoS'].filter(Boolean).join(' · ')
  return {...use,result:{title:success?'Success':'Failure',detail}}
}

// Resolve missing declarations and uncontested tasks without a second payment.
export function settleUnavailable(play: PlayState, actors: Character[], zones: EnvironmentalZone[], actorId?:string) {
  let next = play
  for (const { id, state } of [{ id: undefined, state: play.root }, ...play.independent]) {
    for (const original of state.skillUses ?? []) {
      if (original.result || original.removal?.delay || original.combat?.delay) continue
      const round = original.eventRound ?? original.round
      if(original.expertise && original.useId && actorId && round){
        if(committedResponse(actors,original.useId) ||
            responses(actors,round,original.useId,zones,undefined,true).some(r=>!r.blocked&&!r.passed))continue
        const resolved=resolveExpertise(original,actors,actorId+(id?'/'+id:''))
        next=editEntity(next,id,s=>replaceUse(s,resolved))
        continue
      }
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
