import {withPlayRead} from './play-read.js'
import { deleteField } from './field-deletion.js'
// Independent Tags · Summon, X Summon, Revive, Autonomous N. Deployment and
// removal do not produce a Reaction. Only a new deployment checks When Summon.
import {summonPlan,independentRules} from '@mutts/core/library/combat-zones'
import {currentScope,storedState,withDamage} from './play.js'
import {documentUpdate,effectOperations} from './cleanup.js'
import {portableSources} from './conditions.js'
import {activeTurn} from './turns.js'
import {enemyLock,locked} from './effect-actions.js'
import {autonomousGrant} from './autonomous.js'
import {recordSummon,summonFlaws} from './flaw-events.js'
import {declaring,pendingStep} from './step-lock.js'
import {independentEntry,tokenFor,placement,removed,tokenMoves} from './zone-position.js'
import {el} from './controls.js'
import {openCardPrompt} from './card-prompt.js'
import {reviewedCritical} from './critical.js'
import {rollExpired,rollEncounter,gmChoosesCritical} from './roll-status.js'

// Criticals resolve immediately. Keep the original AP pool in combat until
// its choice is recorded. An already absent Independent may still return.
export function pendingSummonCritical(item,combat=globalThis.game.combat){
  for(const message of globalThis.game.messages??[]){
    const roll=message.flags?.mutts?.rollCard
    if(!roll?.criticalChoiceRequired || roll.criticalChoice || roll.roller!==item.uuid ||
      !message.visible || !message.isContentVisible || rollEncounter(roll)!==combat?.id ||
      rollExpired(roll) || reviewedCritical(message,roll).criticalChoice)continue
    const reason=gmChoosesCritical(roll) && !globalThis.game.user.isGM
      ? 'Awaiting GM Choice for '+item.name+'.' : 'Finish the Critical Choice for '+item.name+' first.'
    return {message,reason}
  }
}

function requireSettledCritical(item,combat){
  const pending=pendingSummonCritical(item,combat)
  if(pending)throw new Error(pending.reason)
}

export function requireSummonTurn(item,scene,combat=globalThis.game.combat) {
  const owner=item.actor
  const turn=activeTurn(owner,combat)
  if(!item.isOwner || !owner.items.has(item.id) || !turn || !placement(item,combat) ||
      (combat.scene && combat.scene.id!==scene.id) || !independentRules(independentEntry(item)).summon)
    throw new Error('Summon or unsummon during the owner’s turn on the combat scene.')
  const token=tokenFor(item,scene)
  if(token && (declaring.has(token.uuid)||pendingStep(token,combat.id+'/'+combat.round)))throw new Error('Complete the pending Move first.')
  return turn
}

export function reviewSummon(item,scene,encounter){
  return withPlayRead(()=>summonPreview(item,scene,encounter))
}

function summonPreview(item,scene,encounter){
  const turn=requireSummonTurn(item,scene,encounter)
  const owner=item.actor,entry=independentEntry(item)
  const scope=currentScope(owner,undefined,encounter)
  const {record,state,limits}=scope
  if(locked(owner,scope))throw new Error('This owner has been removed from combat.')
  const plan=summonPlan(entry,record.play,limits.defeat)
  const revive=independentRules(entry).revive
  if(!revive && locked(item))throw new Error('This Independent cannot recover until combat ends.')
  const child=currentScope(item,undefined,encounter).state
  const flaws=summonFlaws(owner,entry,scope)
  const retained=child.defeated ? 0 : child.ap??0
  const preview={ap:retained,defeated:!revive && child.defeated}
  autonomousGrant(item,preview,{turn,deployed:true})
  const grant=preview.ap-retained
  const signature=JSON.stringify([turn,entry,plan.restrictions,plan.costs,flaws,child.damage,child.defeated,retained,grant,
    placement(item,encounter).children[entry.id],item.getFlag('mutts','autonomousTurn')])
  return {entry,state,plan,flaws,revive,damage:child.damage,retained,grant,signature}
}

export function renderSummonPreview(container,item,scene){
  const {plan,flaws,revive,damage,retained,grant,signature}=reviewSummon(item,scene)
  const list=el('div')
  list.className='summon-review'
  list.append(el('b',plan.restrictions.join(' · ')||'Free Action'))
  for(const line of plan.costs)list.append(el('span',line))
  if(retained)list.append(el('span','Retained AP · '+retained))
  if(grant)list.append(el('span','Autonomous · +'+grant+' AP → '+(retained+grant)+' AP'))
  if(revive)list.append(el('span','Revive · Damage '+damage+' → 0'))
  for(const name of flaws)list.append(el('span',name))
  container.append(list)
  return signature
}

// Never hide the original token as an intermediate step of Redeploy.
// All writes, including the paid receipt, belong to one Foundry batch.
export async function summonOperations(item,scene,zone,redeploy,expected,encounter){
  if(redeploy)requireSettledCritical(item,encounter)
  const owner=item.actor
  const {entry,state,plan,revive,signature}=reviewSummon(item,scene,encounter)
  if(expected && expected!==signature)throw new Error('Summon costs or turn changed. Review again.')
  const combat=encounter??globalThis.game.combat
  const changes={['flags.mutts.placements.'+combat.id+'.children.'+entry.id]:zone}
  const operations=[]
  if(plan.costs.length){
    const stored=JSON.parse(owner.system.portable),target=storedState(owner,stored)
    const paid=plan.paid.root
    const result=paid.damage!==state.damage?withDamage(owner,paid.damage,encounter):paid
    Object.assign(target,{ap:result.defeated?result.ap:paid.ap,damage:result.damage,defeated:result.defeated,trackers:paid.trackers})
    if(JSON.stringify(state.effects)!==JSON.stringify(paid.effects)){
      operations.push(...effectOperations(owner,portableSources(paid.effects)))
      target.effects=[]
    }
    Object.assign(changes,{'system.portable':JSON.stringify(stored)},enemyLock(owner,state,result))
  }
  operations.push(documentUpdate(owner,changes))
  const data=JSON.parse(item.system.portable),child=storedState(item,data)
  if(child.defeated && child.ap)child.ap=0
  if(revive)Object.assign(child,{damage:0,defeated:false})
  const grant=autonomousGrant(item,child,{deployed:true,turn:activeTurn(owner,combat)})
  if(revive || grant)operations.push(documentUpdate(item,{'system.portable':JSON.stringify(data),...grant,
    ...(revive && item.getFlag('mutts','recoveryLock') && {'flags.mutts.recoveryLock':deleteField()})}))

  const card=el('article')
  card.className='mutts-chat mc-summon'
  card.append(el('strong',item.name),el('div',(redeploy?'Redeploy':'Summon')+' · Zone '+zone))
  if(plan.costs.length){
    const receipt=el('details')
    receipt.append(el('summary','✓ '+plan.restrictions.join(' · ')+' · Paid'))
    for(const line of plan.costs)receipt.append(el('div',line))
    card.append(receipt)
  }else if(plan.restrictions.length)card.append(el('small',plan.restrictions.join(' · ')))
  const message=globalThis.ChatMessage.applyMode({
    speaker:globalThis.ChatMessage.getSpeaker({actor:owner}),content:card.outerHTML,flags:{mutts:{}},
  },owner.token?.hidden?'gm':undefined)
  const declaration={action:'create',documentName:'ChatMessage',data:[message]}
  operations.push(declaration)
  await recordSummon(operations,owner,entry,declaration)
  if(redeploy)requireSettledCritical(item,encounter)
  if(reviewSummon(item,scene,encounter).signature!==signature)throw new Error('Review this Summon again.')
  return operations
}

export async function unsummon(item,scene){
  const turn=requireSummonTurn(item,scene)
  const token=tokenFor(item,scene)
  if(!token||removed(item))throw new Error('Review the current deployment.')
  const pending=pendingSummonCritical(item)
  if(pending){
    globalThis.ui?.notifications?.info(pending.reason)
    await openCardPrompt(pending.message)
    return
  }
  const key='flags.mutts.placements.'+turn.combat+'.children.'+independentEntry(item).id
  const ops=[documentUpdate(item.actor,{[key]:null}),tokenMoves(token,null)]
  // Keep both the Independent's balance and this turn's grant receipt.
  await globalThis.foundry.documents.modifyBatch(ops)
}
