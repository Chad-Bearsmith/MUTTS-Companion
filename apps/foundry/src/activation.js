import { activate, activationGroups } from '@mutts/core/library/activation'
import { activationDialog } from '../../companion/src/activation-dialog.ts'
import { documentUpdate, effectOperations } from './cleanup.js'
import { portableSources } from './conditions.js'
import { button, el, sheetDialog } from './controls.js'
import { readItem } from './exchange.ts'
import { currentScope, enforceThreshold, storedState } from './play.js'

export function activationPrompt(doc,skill,toggle){
  if(!doc?.isOwner)return
  const owner=doc.documentName==='Item'?readItem(doc).entry:undefined
  const {record,state}=currentScope(doc)
  const {sheet,play}=record
  const groups=activationGroups(sheet,play,owner)
  const expected=JSON.stringify([sheet,state,play.root.ap,play.root.defeated])
  return activationDialog({name:doc.name,groups,play,owner,skill,toggle,createDialog:sheetDialog,
    submit:async(choice,receipt)=>{
      const live=currentScope(doc)
      if(!doc.isOwner || expected!==JSON.stringify([live.record.sheet,live.state,live.record.play.root.ap,live.record.play.root.defeated]))
        throw new Error('The sheet changed. Reopen the declaration.')
      const result=activate(sheet,play,owner,choice)
      const next=owner?result.independent.find(i=>i.id===owner.id).state:result.root
      const operations=effectOperations(doc,portableSources(next.effects))
      const stored=JSON.parse(doc.system.portable)
      const target=storedState(doc,stored)
      if(target.effects.length || next.damage!==state.damage || next.ap!==state.ap || JSON.stringify(next.trackers)!==JSON.stringify(state.trackers)){
        Object.assign(target,{effects:[],damage:next.damage,ap:next.ap,trackers:next.trackers})
        operations.push(documentUpdate(doc,{'system.portable':JSON.stringify(stored)}))
      }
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
}

export function bindActivation(root,doc,available=root.querySelector('[data-activate]')){
  if(!doc.isOwner || !available)return
  const deploy=button('Deploy',()=>activationPrompt(doc))
  deploy.className='scene-control'
  root.querySelector('.identity .byline')?.append(deploy)
  for(const control of root.querySelectorAll('[data-activate]')){
    control.onclick=()=>activationPrompt(doc,control.dataset.activate)
  }
}
