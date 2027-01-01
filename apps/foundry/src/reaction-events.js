import { deleteField } from './field-deletion.js'
import {inEncounter} from './combat-recipients.js'
import {currentEncounter,combatFor} from './encounter.js'
import { departed } from './combat-recipients.js'
import { receiptNames } from '@mutts/core/library/official-rules'
import { previewIgnore } from '@mutts/core/library/skill-availability'
import { reactionOffer } from '@mutts/core/library/passive-conditions'
import { reference } from './exchange.ts'
import { currentScope, defeatIssue } from './play.js'
import {effectIndex} from './flaw-triggers.js'
import { acceptsEvent, effectKeys, linkKinds } from '@mutts/core/library/reactions'
import { removed as withdrawn, recoveryRemoved } from './zone-position.js'
import { reactionScene, reactionToken, resolutionRoll, targetsSelf } from './scene-recipients.js'
import { selectionId } from './card-history.js'
import { pendingEffects } from './transfer-rules.js'
import { outstanding, rollExpired } from './roll-status.js'

async function eventParticipants(rows,movement,roll,message){
  const tokens = rows.filter((r) => r.token).flatMap(r => [
    r, ...(r.aliasTokens ?? []).map(token => ({ ...r, token, label: globalThis.fromUuidSync?.(token)?.name ?? r.label })),
  ])
  let origin = tokens.find((r) => !r.environment && (
    movement
      ? r.token === movement.token
      : r.token === roll.roller ||
        r.doc.uuid === roll.roller ||
        globalThis.fromUuidSync?.(r.token)?.actor?.uuid === roll.roller ||
        globalThis.fromUuidSync?.(r.token)?.flags?.mutts?.independentItem === roll.roller),
  )
  // Linked copies share a participant. Retain the declared token for
  // recipient-specific outcomes, while giving it the initiator role too.
  if(!movement && origin?.aliasTokens?.length){
    const selected=message.flags.mutts.selectedRecipients
    for(const row of tokens){
      if(row.doc!==origin.doc)continue
      const id=await selectionId(message,row.token)
      if(selected ? selected[id] : roll.declaredTargets?.includes(id)){
        origin=row
        break
      }
    }
  }
  // A missing token on a player's client can just mean hidden. Only the
  // GM reconstructs a departed source, and it never enters the target list.
  if (!origin && !movement && (roll?.delay?.released || roll?.taskRoll) && globalThis.game?.user?.isGM)
    return {tokens,origin:{token:'unavailable/source/'+roll.roller,label:roll.taskRoll?'Roller':'Former caster'}}
  return {tokens,origin}
}

// SRD · Reaction Skills. Resolve only public token identities that this user
// can see. Store a message reference, never a list of private token UUIDs.
export async function reactionEvent(message, rows = reactionScene(), encounter) {
  if((encounter??globalThis.game?.combat)?.flags?.mutts?.closedEvents?.includes(message?.id))return
  if (!message?.visible || !message.isContentVisible) return
  if (message.speaker?.scene && message.speaker.scene !== (encounter?.scene??globalThis.canvas?.scene)?.id) return
  const { movement, rollCard: roll } = message.flags?.mutts ?? {}
  if (!movement && (!roll || !roll.declaredTargets?.length && !roll.eventTags || rollExpired(roll))) return
  if (roll && (outstanding(message,roll) || roll.criticalChoiceRequired&&!roll.criticalChoice)) return
  if (roll?.delay && !roll.delay.released) return
  const {tokens,origin}=await eventParticipants(rows,movement,roll,message)
  if (!origin) return
  if(movement?.cancelled)return
  if(movement?.effect)return {
    source:'effect/'+message.id, recipients:[origin.token],label:origin.label+' · '+movement.effect,
    ...(movement.success!==undefined&&{outcomes:{success:movement.success?[origin.token]:[],failure:movement.success?[]:[origin.token]}}),
  }
  if (movement)
    return {
      ...(movement.success!==undefined&&{outcomes:{success:movement.success?[origin.token]:[],failure:movement.success?[]:[origin.token]}}),
      source: origin.token,
      recipients: [origin.token],
      label: origin.label + ' · Move ' + movement.from + ' → ' + movement.end,
    }
  if(roll.delay?.noEligibleTargets)return {
    source:origin.token, recipients:[], pending:[], targetlessFailure:true,
    initial:roll.degrees, outcomes:{success:[],failure:[]},
    label:origin.label+' · '+roll.name+' · Failed · No eligible targets',
  }
  const selections=message.flags.mutts.selectedRecipients
  const declared = new Set(selections?Object.keys(selections).filter(id=>selections[id]):roll.declaredTargets)
  const recipients = []
  const hashes = new Map()
  const labels = []
  for (const r of tokens) {
    const ids = [r.token]
    if (r === origin) ids.push(roll.roller)
    for (const id of ids) {
      const key=await selectionId(message,id)
      if (!declared.has(key) || departed(roll,key,r.doc,r.token,encounter)) continue
      hashes.set(key,r.token)
      recipients.push(r.token)
      labels.push(r.label)
      break
    }
  }
  if (recipients.length !== declared.size) {
    // A hidden token is never proof of absence. Only the GM may evaluate a
    // partial roster before missing recipients get their failure receipts.
    const recorded=new Set(Object.values(message.flags.mutts.history??{})
      .filter(r=>effectIndex(message.id,r.key,roll)!==undefined && ['failure','success'].includes(r.effectOutcome))
      .flatMap(r=>r.selectionIds??[]))
    for(const id of declared){
      if(hashes.has(id))continue
      if(!recorded.has(id)){
        if(!globalThis.game?.user?.isActiveGM)return
        continue
      }
      // Keep the card-local identity for per-effect outcomes. No missing
      // participant becomes a selectable token or exposes a private name.
      const key='unavailable/recipient/'+id
      hashes.set(id,key)
      recipients.push(key)
      labels.push('Unavailable')
    }
    if(!recipients.length)return
  }
  if(!declared.size){recipients.push(origin.token);labels.push(origin.label)}
  const facts={}
  if(Number.isSafeInteger(roll.degrees)){
    facts.initial=roll.degrees
    if(roll.taskRoll || roll.eventTags?.includes('stamina')||roll.eventTags?.includes('health')){
      if(typeof roll.outcome==='boolean')facts.outcomes={success:roll.outcome?recipients:[],failure:roll.outcome?[]:recipients}
    }else if(!pendingRoll(message)){
      facts.outcomes={success:[],failure:[]}
      facts.effects=[]
      facts.eventTags=rollKeys(roll)
      for(const row of Object.values(message.flags.mutts.history??{})){
        if(!['success','failure'].includes(row.effectOutcome))continue
        const effect=roll.effects?.[effectIndex(message.id,row.key,roll)]
        if(!effect)continue
        for(const id of row.selectionIds??[])if(hashes.has(id)){
          const target=hashes.get(id)
          facts.outcomes[row.effectOutcome].push(target)
          facts.effects.push({target,keys:effectKeys(effect.action,effect.tagName,effect.modifiers),failed:row.effectOutcome==='failure'})
        }
      }
    }
    let parent=roll, token=origin.token
    const visited=new Set()
    while(parent?.eventTags?.includes('x:innate')&&!visited.has(parent)){
      visited.add(parent)
      ;(facts.innateChain??=[]).push(token+'/'+parent.skillId)
      parent=globalThis.game?.messages?.get?.(parent.triggerMessage)?.flags?.mutts?.rollCard
      token=tokens.find(r=>r.doc.uuid===parent?.roller||r.token===parent?.roller)?.token
    }
  }
  return {
    ...facts,source: origin.token,
    pending: facts.outcomes?[]:[...hashes].filter(([id])=>!Object.values(message.flags.mutts.history??{}).some(r=>r.selectionIds?.includes(id))).map(([,token])=>token),
    recipients,
    label:
      origin.label +
      ' · ' +
      roll.name +
      ' → ' +
      labels.join(', '),
  }
}

function rollKeys(roll){
  return roll.eventTags?.flatMap(k=>k.startsWith('x:')?receiptNames(k.slice(2),roll).map(name=>'x:'+name.toLowerCase()):[k]) ?? (roll.fn?[roll.fn.toLowerCase()]:[])
}

// Scope new events to the encounter in which they occurred. A delayed
// declaration retains its original participants after the round has changed.
export function eventScope(roller,encounter) {
  const c = encounter ?? (roller ? combatFor(roller) : currentEncounter())
  return c?.started ? c.id + '/' + c.round : 'table'
}

export function eligibleEvent(message, event, roller, skill, responderScope, preview = true) {
  return !!eventOffer(message, event, roller, skill, responderScope, preview)
}

// Preview only. A paid declaration must already contain the chosen omissions.
export function eventOffer(message, event, roller, skill, responderScope, preview = true, encounter) {
  const combat=encounter??globalThis.game?.combat
  if(combat?.started && combat.combatants && (!encounter && !currentEncounter() || !inEncounter(combat,roller)))return
  if(combat?.started&&((combat.getFlag?.('mutts','roundPhases')?.[combat.round]?.mode??(combat.round===1?'deployment':'normal'))==='deployment'))return
  if (!event || !skill || withdrawn(roller,combat) || recoveryRemoved(roller?.actor??roller,combat) || linkedRolls(message).some(l=>l.pending)) return
  const { movement, rollCard: roll } = message.flags.mutts
  if(roll&&!Number.isSafeInteger(roll.degrees))return
  const scope = movement?.eventScope ?? roll?.eventScope
  if (scope && scope !== eventScope(undefined,encounter)) return
  const stage=event.outcomes?'After Resolution':'Before Resolution'
  if(!skill.tags.some(t=>t.reference?.definitionId==='restriction.automatic')){
    const key=message.id+'/'+stage,stamp=key+'/'+roller.uuid+'/'+skill.id
    const passes=(roller.actor??roller).getFlag?.('mutts','reactionPasses')
    if(passes?.includes(key)||passes?.includes(stamp)||roller.getFlag?.('mutts','reactionPasses')?.includes(stamp))return
  }
  const ownToken = reactionToken(roller,event,encounter?.scene)?.uuid ?? roller.uuid
  const isSelf = id => {
    if(id.startsWith('unavailable/'))return false
    const t = globalThis.fromUuidSync?.(id)
    return id === ownToken || (t?.flags?.mutts?.independentItem ?? t?.actor?.uuid) === roller.uuid
  }
  const self = [event.source, ...event.recipients].find(isSelf) ?? ownToken
  const keys = movement ? movement.keys??['move','other'] :
    rollKeys(roll)
  const match = entry => acceptsEvent(entry, self, event, roll?.skillId, keys, roll?.fn==='Untrained') || undefined
  const accepted = preview ? previewIgnore(skill, match)?.skill : match(skill) && skill
  if (!accepted) return
  const live = responderScope ?? currentScope(roller,undefined,encounter)
  if (defeatIssue(live, accepted)) return
  const {state, limits} = live
  const offer = reactionOffer(accepted, state, reference, () => limits.defeat)
  if (!offer || (!preview && offer !== skill)) return
  if (Array.from(globalThis.game.messages).some(m => {
    const used = m.flags?.mutts?.rollCard
    return used?.roller === roller.uuid && used.skillId === skill.id && used.triggerMessage === message.id
  })) return
  return offer
}

export async function recentEvents() {
  const rows = reactionScene()
  const messages = Array.from(globalThis.game.messages ?? [])
    .reverse()
    .filter(
      (m) =>
        m.visible &&
        m.isContentVisible &&
        (m.flags?.mutts?.movement || m.flags?.mutts?.rollCard?.eventTags || m.flags?.mutts?.rollCard?.declaredTargets?.length),
    )
    .filter(m => (m.flags.mutts.movement ?? m.flags.mutts.rollCard).eventScope === eventScope())

  const list = await Promise.all(
    messages.map(async (message) => ({ id: message.id, event: await reactionEvent(message, rows) })),
  )
  return new Map(list.filter((x) => x.event).map((x) => [x.id, x.event]))
}

export function pendingRoll(message) {
  const {rollCard:roll,selectedRecipients,history,removals}=message.flags.mutts
  return Boolean(outstanding(message,roll)||pendingEffects(message.id,roll,selectedRecipients,Object.values(history??{}),removals))
}

// Follow actual receipt links, including a nested response to a resolved
// child. Never surface a hidden roll or traverse a malformed cycle twice.
export function childRolls(message) {
  return Array.from(globalThis.game?.messages??[]).filter(child=>{
    const roll=child.flags?.mutts?.rollCard
    return child.visible && child.isContentVisible && roll?.triggerMessage && roll.triggerMessage===message.id &&
      !rollExpired(roll) && !roll.delay?.noEligibleTargets && (!roll.delay || roll.delay.released)
  })
}

export function pendingChildren(message,seen=new Set()){
  if(seen.has(message.id))return []
  seen.add(message.id)
  return childRolls(message).flatMap(child=>{
    const leaves=pendingChildren(child,seen)
    return leaves.length ? leaves : pendingRoll(child)?[child]:[]
  })
}

export function linkedRolls(message) {
  return childRolls(message).flatMap(child=>{
    const roll=child.flags.mutts.rollCard
    const keys=roll.eventTags??[]
    const mixed=linkKinds(keys).length===2
    const pending=pendingRoll(child)||!!pendingChildren(child).length
    const redirect=message.flags?.mutts?.redirects?.[child.id]
    // Only split mixed cards. Older single-effect receipts need no effect index.
    return (mixed?['opposing','support']:[undefined]).map(kind=>{
      const support=kind==='support'
      const results=Object.values(child.flags.mutts.history??{}).flatMap(row=>{
        if(!Number.isSafeInteger(row.reactionValue)||row.effectOutcome==='failure')return []
        if(kind){
          const effect=roll.effects?.[effectIndex(child.id,row.key??'',roll)]
          if(!effect || !linkKinds([(effect.tagName??effect.label??'').toLowerCase()]).includes(kind))return []
        }
        return (row.selectionIds??[]).flatMap(id=>{
          const target=roll.linkTargets?.[id]
          return target?[{target,value:row.reactionValue}]:[]
        })
      })
      return {source:'all',redirect:support?undefined:redirect,
        keys:kind?keys.filter(k=>support?k==='support':k!=='support'):keys,
        label:kind?roll.name+' · '+(support?'Support':'Opposition'):roll.name,results,pending}
    })
  })
}

// An initiating target opposes every recipient. Token identities are always
// translated between the two cards, including when targets are declared late.
export async function reactionTargets(parent,event,roller,targets,ids,role){
  const {rollCard,movement}=parent.flags.mutts
  const self=targetsSelf(resolutionRoll(rollCard,parent))
  const single=rollCard?.taskRoll || rollCard?.eventTags?.some(k=>k==='health'||k==='stamina')
  const pairs=await Promise.all(targets.map(async({target},i)=>{
    const token=target===roller.uuid?reactionToken(roller,event)?.uuid:target
    if(!token)throw new Error('Review the reacting token.')
    // Health and Stamina consume one adjustment. Self rolls use the
    // document key at declaration, ordinary rolls use the exact token.
    const all=movement?.effect || (token===event.source && (role!=='Recipient'||single))
    const recipient=self && token===event.source ? rollCard.roller : token
    return [ids[i],all?'all':await selectionId(parent,recipient)]
  }))
  return Object.fromEntries(pairs)
}

// GM corrections change only pending slots. Resolve the original initiator
// even when a vanished recipient prevents reconstruction of the full event.
export async function correctionLinks(message,roll,removed,added,scene=reactionScene(),role=roll.reactionRole??roll.roleOptions?.[0]){
  const parent=globalThis.game.messages.get(roll.triggerMessage)
  const {movement,rollCard}=parent?.flags?.mutts??{}
  if(!movement&&!rollCard)throw new Error('Original trigger unavailable.')
  const {origin}=await eventParticipants(scene,movement,rollCard,parent)
  if(!origin)throw new Error('Original initiator unavailable.')
  return relinkTargets(message,roll,parent,origin.token,removed,added,role)
}

// A Reaction can itself be intercepted. Translate the new token into both
// cards' independent selection IDs in the same update as the replacement.
export async function interposeLinks(message,removed,token,scene=reactionScene()){
  const roll=message.flags.mutts.rollCard
  const parent=globalThis.game.messages.get(roll.triggerMessage)
  const {movement,rollCard}=parent?.flags?.mutts??{}
  if(!movement&&!rollCard)return {}
  const {origin}=await eventParticipants(scene,movement,rollCard,parent)
  const role=roll.reactionRole??roll.roleOptions?.[0]??(roll.eventTags?.includes('x:recipient only')?'Recipient':undefined)
  return relinkTargets(message,roll,parent,origin?.token,removed,[{target:token}],role)
}

async function relinkTargets(message,roll,parent,source,removed,added,role){
  const ids=await Promise.all(added.map(t=>selectionId(message,t.target)))
  if(role && roll.roleOptions && !roll.roleOptions.includes(role))throw new Error('Review the Reaction role.')
  const links=await reactionTargets(parent,{source},{uuid:roll.roller},added,ids,role)
  const changes={}
  if(role && added.some(t=>t.target===source))changes['flags.mutts.rollCard.reactionRole']=role
  for(const id of removed)if(!Object.hasOwn(links,id))changes['flags.mutts.rollCard.linkTargets.'+id]=deleteField()
  for(const [id,value] of Object.entries(links))changes['flags.mutts.rollCard.linkTargets.'+id]=value
  return changes
}

// A delayed reaction can outlive the original response window. Freeze the
// qualified participants without putting private UUIDs or labels onto chat.
export async function freezeTrigger(message,event){
  const ids=keys=>Promise.all(keys.map(k=>selectionId(message,k)))
  return {...(event.targetlessFailure&&{targetlessFailure:true}),source:await selectionId(message,event.source),recipients:await ids(event.recipients),
    ...(event.outcomes&&{outcomes:{success:await ids(event.outcomes.success),failure:await ids(event.outcomes.failure)}})}
}
export async function thawTrigger(message,snapshot,scene=reactionScene()){
  const names=new Map()
  await Promise.all(scene.flatMap(r=>[r.token,...r.aliasTokens??[]]).filter(Boolean).map(async t=>names.set(await selectionId(message,t),t)))
  // Unavailable participants aren't selectable. Keep their event identity for
  // source-only/recipient-only qualifications without revealing their names.
  const key=id=>names.get(id)??'unavailable/'+id
  return {...(snapshot.targetlessFailure&&{targetlessFailure:true}),source:key(snapshot.source),recipients:snapshot.recipients.map(key),
    ...(snapshot.outcomes&&{outcomes:{success:snapshot.outcomes.success.map(key),failure:snapshot.outcomes.failure.map(key)}})}
}
