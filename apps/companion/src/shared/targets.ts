import { previewIgnore } from '@mutts/core/library/skill-availability'
import { reactionOffer } from '@mutts/core/library/passive-conditions'
import { coreReference } from '../library/core.ts'
import { removalRule } from '../library/removal.ts'
import { hasParticipantEffects } from '../library/removal-declaration.ts'
import { damageLimit } from '../library/fdos.ts'
import { acceptsEvent, eventTags,relevantEvent, reactionTotals, type ReactionLink } from '@mutts/core/library/reactions'
import type { EnvironmentalZone } from '../library/environment.ts'
import { redirectTargets, targeting, type Trigger, type TargetFacts } from '@mutts/core/library/targeting'
import type { Skill } from '@mutts/core/domain/sheet'
import { entityPlay,type PaidSkillUse } from '@mutts/core/domain/play'
import { availableTarget } from '../library/combat-targets.ts'
import { child, position, side, type Positioned } from './movement.ts'
export function eligibility(
  skill: Skill,
  actors: Positioned[],
  self: string,
  deployment = false,
  trigger?: Trigger,
  areas: EnvironmentalZone[] = [],
  tracked = true,
  snapshot?: { source?: TargetFacts; removal?: PaidSkillUse['removal'] },
) {
  const rows = actors.flatMap((a) => {
    const fact = (id?: string): TargetFacts => ({
      key: a.id + (id ? '/' + id : ''),
      state: a.play && entityPlay(a.play, id),
      side: side(a),
      zone: position(a, id),
      removed: !availableTarget(a, id),
    })
    return [fact(), ...(a.sheet?.skills.flatMap((s) => (s.function === 'Independent' ? [fact(s.id)] : [])) ?? [])]
  })
  // Even a Reaction aimed at the initiator may require a condition on
  // the original recipient. Only Remove may actually select the Zone.
  if (!deployment && areas.length) {
    // Receipts predating v210 omitted Effect Tags from the saved range snapshot.
    const selectable = !!snapshot?.removal || !!removalRule(skill)
    for (const area of areas) {
      if (area.active && area.interactible && (selectable || trigger?.recipients.includes(area.id)))
        rows.push({key: area.id, coverage: area.coverage, state: {effects: area.effects}, conditionOnly: !selectable})
    }
  }
  return targeting(skill, rows.find((r) => r.key === self) ?? snapshot?.source ?? { key: self }, rows, deployment, trigger, tracked)
}

export function offeredReaction(actor: Positioned, self: string, skill: Skill) {
  if (!actor.sheet || !actor.play) return
  const ownerId = self.split('/')[1]
  const state = entityPlay(actor.play, ownerId)
  return reactionOffer(skill, state, coreReference, () =>
    damageLimit({key:self, name:actor.name, sheet:actor, owner:child(actor, ownerId)}, state))
}

// Reaction Skills · identify a specific event, never assume the most recent one.
export function reactionEvents(actors: Positioned[], round: number | undefined, skill: Skill, self: string, preview = false) {
  const events: { id: string; label: string; trigger: Trigger; offer: Skill }[] = []
  if (!round || round===1) return events
  const all=receipts(actors)
  const [actorId, ownerId] = self.split('/')
  const actor = actors.find(a => a.id === actorId)
  if (!actor || !availableTarget(actor, ownerId)) return events
  const play = actor.play
  const candidate = actor?.sheet && play ? offeredReaction(actor, self, skill) : skill
  if (!candidate) return events
  const add = (id: string, label: string, trigger: Trigger, sourceSkill: string | undefined, keys: string[]) => {
    const match = (candidate: Skill) => acceptsEvent(candidate, self, trigger, sourceSkill, keys) || undefined
    const offer = preview ? previewIgnore(candidate, match)?.skill : match(skill) && skill
    if (offer) events.push({id, label, trigger: relevantEvent(offer, trigger, keys), offer})
  }
  const used = new Set(play && entityPlay(play, ownerId).skillUses?.flatMap(u =>
    u.id === skill.id && u.round === round ? u.reactedTo ?? [] : []))
  for (const actor of actors) {
    if (!actor.play || !actor.sheet) continue
    for (const owner of [undefined, ...actor.sheet.skills.filter((s) => s.function === 'Independent')]) {
      const source = actor.id + (owner ? '/' + owner.id : '')
      const name = owner ? actor.name + ' · ' + owner.name : actor.name
      for(const event of entityPlay(actor.play,owner?.id).applications??[]){
        const trigger:Trigger={source:'effect/'+event.id,recipients:[source]}
        if(event.success!==undefined)trigger.outcomes={success:event.success?[source]:[],failure:event.success?[]:[source]}
        const keys=event.damage?['damage','attack','other','x:'+event.damage.toLowerCase()]:['recover','other']
        if(!pendingReaction(actors,event.id,all))
          add(event.id,name+' · '+(event.damage?'Recurring '+event.damage:'Regenerate'),trigger,undefined,keys)
      }
      const task=actor.review?.reactionTask
      if(task&&task.round===round&&task.owner===owner?.id){
        const trigger:Trigger={source:task.origin??source,recipients:[source],initial:task.roll?.deg}
        if(task.success!==undefined)trigger.outcomes={success:task.success?[source]:[],failure:task.success?[]:[source]}
        if(!pendingReaction(actors,task.id))add(task.id,name+' · '+task.label,trigger,task.roll?task.keys[0]:undefined,task.keys)
      }
      const move = actor.review?.lastMove
      if (move?.round === round && !pendingReaction(actors,source+'/move/'+move.revision,all) && move.owner === owner?.id && task?.id!==source+'/move/'+move.revision)
        add(source+'/move/'+move.revision, name+' · Move', {source, recipients:[source]}, undefined, ['move','other'])
      const skills = owner?.entity?.skills ?? actor.sheet.skills
      for (const use of entityPlay(actor.play, owner?.id).skillUses ?? []) {
        if (!use.useId || !use.roll || (use.eventRound??use.round) !== round || use.combat?.delay || use.removal?.delay) continue
        const targetlessFailure=use.result?.title==='Failed' && !use.declared?.length
        if(actor.review?.closedEvents?.includes(use.useId))continue
        const current=interposed(actors,use,source)
        // A mixed Skill has one trigger. The combat order excludes Environmental
        // Zones, and completed Remove picks leave the pending list. Keep both,
        // applying Interpose in order without reviving replaced recipients.
        const declared = (current.declared ?? []).map(id =>
          (current.redirects ?? []).reduce((key, r) => r.from.includes(key) ? r.to : key, id))
        const targets = [...new Set([
          ...declared,
          ...(current.combat?.recipientOrder ?? current.combat?.remaining ?? []),
          ...(current.removal?.targets ?? []),
          ...(current.removalOutcomes ?? []).map(r => r.target),
        ])]
        const recipients=targetlessFailure?[]:targets.length?targets:[source]
        if(pendingReaction(actors,use.useId,all)) continue
        const trigger:Trigger={source,recipients,initial:use.roll.degrees}
        if(targetlessFailure)trigger.targetlessFailure=true
        if(use.expertise && use.result){
          const ok=use.result.title==='Success'
          trigger.outcomes={success:ok?[source]:[],failure:ok?[]:[source]}
        }else if(use.result){
          const rows=use.combat?.resolved?.filter(r=>r.mode==='apply')??[]
          const removals=use.removalOutcomes??[]
          trigger.effects=[...rows.flatMap(r=>r.effects?.map(e=>({...e,target:r.id}))??[]),...removals]
          trigger.outcomes={
            success:[...new Set([...rows.filter(r=>r.success??r.fdos>=0).map(r=>r.id),...removals.filter(r=>!r.failed).map(r=>r.target)])],
            failure:[...new Set([...rows.filter(r=>r.failure??r.fdos<0).map(r=>r.id),...removals.filter(r=>r.failed).map(r=>r.target)])],
          }
        }
        const chain:string[]=[]
        let node=all.find(r=>r.use===use)
        while(node?.use.eventTags?.includes('x:innate')&&chain.length<all.length){
          chain.push(node.source+'/'+node.use.id)
          const id=node.use.triggerId
          node=id?all.find(r=>r.use.useId===id):undefined
        }
        if(chain.length)trigger.innateChain=chain
        const origin = skills.find((s) => s.id === use.id)
        const keys = use.eventTags ?? (origin ? eventTags(origin, use.combat?.damage) : [])
        add(use.useId, name+' · '+(origin?.name ?? 'Skill')+' · Use '+(use.sequence ?? 1), trigger, use.id, keys)
      }
    }
  }
  // A departed caster is a trigger source, never an extra responder or selectable target.
  for(const actor of actors)for(const item of formerEvents(actor)){
    const {source,label,use}=item
    if(item.closed || !use.useId || !use.roll || pendingReaction(actors,use.useId,all))continue
    const active=interposed(actors,use,source)
    const recipients=[...new Set([...(active.combat?.remaining??[]),...(active.removal?.targets??[])])]
    const trigger:Trigger={source,recipients:use.expertise?[source]:recipients.length?recipients:active.declared??[],initial:use.roll.degrees}
    if(item.outcomes)trigger.outcomes=item.outcomes
    if(item.effects)trigger.effects=item.effects
    if(use.result?.title==='Failed'&&!trigger.recipients.length)trigger.targetlessFailure=true
    add(use.useId,label,trigger,use.id,use.eventTags??[])
  }
  const passes=actors.find(a=>a.id===actorId)?.review?.reactionPasses
  const automatic=skill.tags.some(t=>t.reference?.definitionId==='restriction.automatic')
  return events.filter(e => !used.has(e.id) && (automatic ||
    !passes?.includes([round,e.id,e.trigger.outcomes?'After Resolution':'Before Resolution'].join(':'))))
}


export function receipts(actors: Positioned[], includeFormer = true) {
  const live=actors.flatMap(a => {
    if (!a.play || !a.sheet) return []
    return [undefined,...a.sheet.skills.filter(s=>s.function==='Independent')].flatMap(owner =>
      (entityPlay(a.play!,owner?.id).skillUses??[])
      // Transferred receipts only retain local costs and cooldowns.
      .filter(use=>!(use.result && (use.combat?.delay || use.removal?.delay)))
      .map(use=>({
        use,source:a.id+(owner?'/'+owner.id:''),
        label:(owner?.name??a.name)+' · '+((owner?.entity?.skills??a.sheet!.skills).find(s=>s.id===use.id)?.name??'Reaction'),
      })))
  })
  if(!includeFormer)return live
  return live.concat(actors.flatMap(actor=>formerEvents(actor)))
}

function formerEvents(actor:Positioned) {
  const item=actor.review?.former?.find(d=>!d.left && !(d.kind==='skill' && d.indefinite))
  const events=[...actor.review?.formerEvents??[]]
  if(item?.kind==='skill' && !item.use.combat?.delay?.deferred && !item.use.removal?.delay?.deferred)
    events.push(item)
  return events
}

export function reactionLinks(actors: Positioned[], parent:PaidSkillUse | Pick<PaidSkillUse,"useId">, source:string):(ReactionLink & {useId?:string})[] {
  if(!parent.useId)return []
  const all=receipts(actors)
  const origin='id' in parent?parent:all.find(r=>r.use.useId===parent.useId)?.use
  const redirects=origin && interposed(actors,origin,source,all).redirects
  return all.filter(({use})=>use.triggerId===parent.useId&&!use.combat?.delay&&!use.removal?.delay)
    .map(({use,label})=>({
      redirect:redirects?.find(r=>r.reaction===use.useId),
      source,label,recipientOnly:use.reactionRole==='Recipient'||(!use.reactionRole&&use.eventTags?.includes('x:recipient only')),useId:use.useId,keys:use.eventTags??[],pending:!use.result,
      results:(use.combat?.resolved??[]).filter(r=>r.mode==='apply' && (r.link??r.fdos)>=0 &&
        !r.effects?.some(e=>e.failed && e.keys.some(k=>k==='defend'||k==='oppose'||k==='support')))
        .map(r=>({target:r.id,value:r.link??r.fdos})),
    }))
}

export function checkReactions(actors:Positioned[],use:PaidSkillUse,source:string,input?:import('../library/fdos.ts').ResolutionInput) {
  const links=reactionLinks(actors,use,source)
  if(use.useId && pendingReaction(actors,use.useId))throw new Error('Resolve the pending Reaction first.')
  if(!input)return
  const totals=reactionTotals(links,input.target)
  if(totals.support!==(input.linked?.support??0)||totals.opposing!==(input.linked?.opposing??0))
    throw new Error('Reactions changed. Review the result again.')
  if(!links.length||!use.roll||input.mode!=='apply')return
  const {support=0,opposing=0}=input
  const {weak,degrees}=use.roll
  const base=weak&&degrees>0?Math.ceil(degrees/2):degrees
  if(!Number.isSafeInteger(support)||!Number.isSafeInteger(opposing)||support<totals.support||
    opposing<totals.opposing||input.fdos!==base+support-opposing)
    throw new Error('Check the linked Reaction adjustments.')
}

// A resolved Reaction can itself trigger an After Resolution response.
// Walk through resolved receipts too, without adding their modifiers to the parent.
export function relatedEvents(actors: Positioned[], id: string, all = receipts(actors)) {
  const children = new Map<string, string[]>()
  for (const { use } of all) {
    if (!use.triggerId || !use.useId || use.combat?.delay || use.removal?.delay) continue
    const ids = children.get(use.triggerId) ?? []
    ids.push(use.useId)
    children.set(use.triggerId, ids)
  }
  const related = new Set([id])
  for (const parent of related) {
    for (const child of children.get(parent) ?? []) related.add(child)
  }
  return related
}

export function pendingReaction(actors: Positioned[], id: string, all = receipts(actors)) {
  const related = relatedEvents(actors, id, all)
  return all.some(({ use }) => use.triggerId && related.has(use.triggerId) &&
    !use.result && !use.combat?.delay && !use.removal?.delay)
}

// SRD 42 · Interpose changes pending targets only. An initiator selection
// replaces every target, but never applies the same effect to the guard twice.
export function redirectable(parent:PaidSkillUse) {
  if(parent.result || parent.removal?.delay || parent.combat?.delay)return []
  const done=new Set([...(parent.combat?.resolved??[]).map(r=>r.id),...(parent.removalOutcomes??[]).map(r=>r.target)])
  return [...new Set([...(parent.combat?.remaining??[]),...(parent.removal?.targets??[])])].filter(k=>!done.has(k))
}

export function interposePreview(actors:Positioned[],id:string|undefined,guard:string,opposed:string[],role?:PaidSkillUse['reactionRole']){
  const origin=id&&receipts(actors).find(r=>r.use.useId===id)
  if(!origin)return
  const parent=interposed(actors,origin.use,origin.source)
  if(parent.combat?.resolved?.some(r=>r.id===guard)||parent.removalOutcomes?.some(r=>r.target===guard))return
  const plan=redirectTargets(origin.source,redirectable(parent),opposed,guard,role)
  if(plan.from.length)return plan
}

// SRD 43 · Delay and Interpose. Use the paid Tags, even if the Skill
// was edited later. The trigger may have resolved during the delay.
export function delayedInterpose(actors:Positioned[],use:PaidSkillUse,guard:string,targets:string[]){
  const keys=use.eventTags
  if(!(use.combat?.delay?.deferred || use.removal?.delay?.deferred) || !use.reactionTrigger ||
      !keys?.includes('x:interpose') || !keys.some(key=>key==='defend'||key==='oppose'))return
  const [root,child]=guard.split('/')
  if(!actors.some(a=>a.id===root && availableTarget(a,child)))return
  return interposePreview(actors,use.triggerId,guard,targets,use.reactionRole)
}

export function declareDelayedInterpose(actors:Positioned[],use:PaidSkillUse,guard:string,targets:string[]){
  if(!delayedInterpose(actors,use,guard,targets))throw new Error('Review Interpose. The opposed targets changed.')
  return {...use,eventTags:[...use.eventTags!,'interposing']}
}

// SRD 44 · Interpose replaces only the recipients of successful Opposition.
// A secondary hit cannot make a failed Defend succeed (including a critical at 0).
export function successfulOpposition(use:PaidSkillUse) {
  if(!use.result || (use.roll?.choice && use.roll.degrees<0))return []
  return (use.combat?.resolved??[]).flatMap(row=>{
    const opposition=row.effects?.find(e=>e.keys.some(k=>k==='defend'||k==='oppose'))
    return row.mode==='apply' && !opposition?.failed && (row.link??row.fdos)>=0 ? [row.id] : []
  })
}

export function interposed(actors:Positioned[],parent:PaidSkillUse,source:string,all?:ReturnType<typeof receipts>):PaidSkillUse {
  if(!parent.useId||parent.result||(!parent.combat&&!parent.removal))return parent
  for(const {use,source:guard,label} of all??receipts(actors)){
    const reaction=use.useId
    if(!reaction||use.triggerId!==parent.useId||!use.eventTags?.includes('interposing')||
       use.combat?.delay||use.removal?.delay||parent.redirects?.some(r=>r.reaction===reaction))continue
    if(!actors.some(a=>a.id===guard.split('/')[0]&&availableTarget(a,guard.split('/')[1])))continue
    if(parent.combat?.resolved?.some(r=>r.id===guard)||parent.removalOutcomes?.some(r=>r.target===guard))continue
    const {from,replace}=redirectTargets(source,redirectable(parent),successfulOpposition(use),guard,use.reactionRole)
    if(!from.length)continue
    const unique=(keys:string[])=>[...new Set(keys.map(replace))]
    const {combat,removal}=parent
    // Preserve display names even when an original recipient leaves the roster.
    const names=[...parent.redirectNames??[]]
    for(const id of [...parent.declared??[],...from,guard]){
      if(names.some(n=>n.id===id))continue
      const [root,child]=id.split('/')
      const actor=actors.find(a=>a.id===root)
      const name=child?actor?.sheet?.skills.find(s=>s.id===child)?.name:actor?.name
      if(name)names.push({id,name})
    }
    names.push({id:reaction,name:label.slice(label.indexOf(' · ')+3)})
    parent={...parent,redirectNames:names,redirects:[...parent.redirects??[],{reaction,from,to:guard}]}
    if(combat){
      // A Zone had only Remove picks. Its replacement can also receive
      // the participant effects, even when no participant was selected.
      const addGuard=hasParticipantEffects(parent)?[guard]:[]
      const order=combat.recipientOrder??[...combat.resolved?.map(r=>r.id)??[],...combat.remaining]
      parent.combat={...combat,remaining:unique([...combat.remaining,...addGuard]),
        recipientOrder:unique([...order,...addGuard])}
    }
    if(removal){
      const picks=removal.pending?.map(p=>({...p,target:replace(p.target)}))
      parent.removal={...removal,targets:unique(removal.targets),
        pending:picks?.filter((p,i)=>picks.findIndex(r=>r.target===p.target&&r.group===p.group)===i)}
    }
  }
  return parent
}
