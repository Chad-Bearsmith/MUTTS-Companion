import {needsDeployment,currentEncounter,memberPlacement} from './encounter.js'
import {recordSummon} from './flaw-events.js'
import {deploying} from './combat-phases.js'
import {tokenSide,tokenMoves,zoneOf,removed,sceneZones} from './zone-position.js'
import { activate, activationGroups } from '@mutts/core/library/activation'
import { activationDialog } from '../../companion/src/activation-dialog.ts'
import { documentUpdate, effectOperations } from './cleanup.js'
import { portableSources } from './conditions.js'
import {deployment,checkPlacement,resetDeploymentAP} from '../../companion/src/deployment.ts'
import { el, sheetDialog } from './controls.js'
import { readItem } from './exchange.ts'
import { currentScope, enforceThreshold, storedState } from './play.js'

export function placementOf(member){
  return memberPlacement(member)
}
function deploymentFor(member,record){
  const occupied=Array.from(member.parent.combatants).flatMap(c=>{
    if(!c.actor||c===member||tokenSide(c.token)===tokenSide(member.token))return []
    const p=placementOf(c)
    return p?[zoneOf(c.token)??p.zone,...Object.values(p.children)]:[]
  })
  return deployment(record.sheet,record.play,occupied,zoneOf(member.token),sceneZones(member.token?.parent ?? member.parent.scene ?? globalThis.canvas?.scene))
}
export function activationPrompt(doc,skill,toggle,member){
  if(!doc?.isOwner||removed(doc))return
  const owner=doc.documentName==='Item'?readItem(doc).entry:undefined
  const {record,state}=currentScope(doc)
  const {sheet,play}=record
  const groups=activationGroups(sheet,play,owner)
  const round=member?.parent.round
  const expected=JSON.stringify([sheet,state,play.root.ap,play.root.defeated])
  const validPlacement=()=>{
    const combat=member.parent
    return doc.isOwner && combat===currentEncounter() && combat.round===round &&
      combat.combatants.get(member.id)===member && member.actor===doc &&
      (round===1 ? combat.combatant===member : needsDeployment(member)) && !placementOf(member)
  }
  const dialog=activationDialog({name:doc.name,groups,play,owner,skill,toggle,createDialog:sheetDialog,
    round,plan:member&&deploymentFor(member,record),
    submit:async(choice,receipt,placement)=>{
      if(removed(doc))throw new Error('Summon this Independent first.')
      if(!member && deploying(doc))throw new Error('Declare active Boons through Deployment.')
      const live=currentScope(doc)
      if(!doc.isOwner || expected!==JSON.stringify([live.record.sheet,live.state,live.record.play.root.ap,live.record.play.root.defeated]))
        throw new Error('The sheet changed. Reopen the declaration.')
      const activated=groups.length?activate(sheet,play,owner,choice):play
      const result=member?resetDeploymentAP(activated):activated
      const next=owner?result.independent.find(i=>i.id===owner.id).state:result.root
      const operations=effectOperations(doc,portableSources(next.effects))
      const stored=JSON.parse(doc.system.portable)
      const target=storedState(doc,stored)
      const changes={}
      if(member){
        if(!validPlacement())throw new Error('Deployment has changed.')
        const plan=deploymentFor(member,live.record)
        const children=checkPlacement(plan,placement)
        changes['flags.mutts.placements.'+member.parent.id]={zone:placement.zone,children}
        if(member.token)operations.push(tokenMoves(member.token,placement.zone,undefined,children))
        receipt.changes.unshift('Combat Zone '+placement.zone)
        for(const child of plan.children){
          const zone=children[child.id]
          receipt.changes.push(child.name+(zone?' · Zone '+zone:' · Removed'))
          if(zone && child.summon)await recordSummon(operations,doc,child)
          const revive=zone && child.revive
          const ap=play.independent.find(i=>i.id===child.id)?.state.ap
          if(!revive && !ap)continue
          const item=doc.items.find(i=>i.type==='skill'&&i.system.portable&&readItem(i).entry.id===child.id)
          const raw=JSON.parse(item.system.portable)
          const childState=storedState(item,raw)
          if(revive)Object.assign(childState,{damage:0,defeated:false})
          if(ap)childState.ap=0
          operations.push(documentUpdate(item,{'system.portable':JSON.stringify(raw)}))
        }
      }
      if(target.effects.length || next.damage!==state.damage || next.ap!==state.ap || JSON.stringify(next.trackers)!==JSON.stringify(state.trackers)){
        Object.assign(target,{effects:[],damage:next.damage,ap:next.ap,trackers:next.trackers})
        changes['system.portable']=JSON.stringify(stored)
      }
      if(Object.keys(changes).length)operations.push(documentUpdate(doc,changes))
      if(owner && result.root.ap!==play.root.ap){
        const parent=JSON.parse(doc.actor.system.portable)
        parent.play.root.ap=result.root.ap
        operations.push(documentUpdate(doc.actor,{'system.portable':JSON.stringify(parent)}))
      }
      // A receipt only. Activation is not a Skill use, roll or trigger.
      const actor=doc.actor??doc
      const card=el('article')
      card.className='mutts-chat'
      const label=el('small',doc.name+' · '+(skill?'Activation':'Deployment'))
      label.className='mc-kind'
      const title=el('h3',receipt.title)
      title.className='mc-title'
      card.append(label,title)
      for(const change of receipt.changes)card.append(el('div',change))
      if(receipt.payment){
        const paid=el('div','✓ '+receipt.payment)
        paid.className='activation-paid'
        card.append(paid)
      }
      const data=globalThis.ChatMessage.applyMode({speaker:globalThis.ChatMessage.getSpeaker({actor}),content:card.outerHTML},actor.token?.hidden?'gm':undefined)
      operations.push({action:'create',documentName:'ChatMessage',data:[data]})
      await globalThis.foundry.documents.modifyBatch(operations)
      await enforceThreshold(doc)
    }})
  if(member){
    dialog.dataset.deploymentPrompt=member.id
    dialog.addEventListener('mutts-turn-refresh',()=>{
      if(!validPlacement())dialog.close()
    })
  }
  return dialog
}

export function bindActivation(root,doc,available=root.querySelector('[data-activate]')){
  if(!doc.isOwner || !available)return
  for(const control of root.querySelectorAll('[data-activate]')){
    control.onclick=()=>activationPrompt(doc,control.dataset.activate)
  }
}
