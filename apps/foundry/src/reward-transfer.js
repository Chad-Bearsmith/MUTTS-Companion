// Wealth & Rewards → Transferable / Attached To X. The table confirms the combat zone.
import {tagVariableValue} from '@mutts/core/library/reference'
import {bareName} from '@mutts/core/domain/bound-name'
import {sceneRecipients} from './scene-recipients.js'
import {portableSources} from './conditions.js'
import {spentSkill} from './spent-skill.js'
import {casterCombats} from './turns.js'
import {currentScope,storedState} from './play.js'
import {readItem,itemSource} from './exchange.ts'
import {tagId,hasRule} from './declarations.js'
import {commitReceipt} from './card-receipt.js'
import {documentUpdate,effectOperations} from './cleanup.js'
import {el,choose,button,promptActions,sheetDialog,showDialog} from './controls.js'

function skills(doc){
  return doc.documentName==='Item'?readItem(doc).entry.entity?.skills??[]:doc.items.filter(i=>i.type==='skill').map(i=>readItem(i).entry)
}
function attached(doc,id){
  const list=skills(doc),root=list.find(s=>s.id===id)
  if(!hasRule(root,'reward-unique.transferable'))throw new Error('This Skill is no longer Transferable.')
  if(spentSkill(root,currentScope(doc).state))throw new Error('This Reward is expended.')
  const sameName=list.filter(s=>s.name===root.name && hasRule(s,'reward-unique.transferable'))
  const parts=list.filter(s=>s.tags.some(t=>{
    if(tagId(t)!=='reward-unique.attached-to-x')return false
    const binding=bareName(tagVariableValue(t,'X'))
    if(binding===root.name && sameName.length>1)throw new Error('Disambiguate the attachment binding before transferring.')
    return binding===root.id||binding===root.name
  }))
  return [root,...parts]
}

export function transferDialog(from,id){
  const initial=attached(from,id)
  const eligible=()=>sceneRecipients().filter(r=>r.doc.isOwner && r.doc.uuid!==from.uuid &&
    !initial.some(s=>s.function==='Independent' && r.doc.documentName==='Item'))
  const dialog=sheetDialog('Transfer Skill',initial[0].name)
  dialog.append(el('p',initial.map(s=>s.name).join(' · ')))
  const combat=()=>casterCombats(from.uuid).length>0
  const fighting=combat()
  const target=choose(dialog,fighting?'Recipient in the Same Combat Zone':'Recipient',[['','Choose a Recipient'],...eligible().map(r=>[r.doc.uuid,r.label])])
  const payment=fighting && choose(dialog,'Pay 1 AP',[['from','Current Owner'],['to','Recipient']])
  dialog.append(promptActions(dialog,button('Confirm Transfer',async()=>{
    const to=eligible().find(r=>r.doc.uuid===target.value)?.doc
    if(!to || !from.isOwner)throw new Error('An owner of both entities or a GM must confirm the transfer.')
    if(to.documentName==='Item' && from.documentName==='Actor' && from.items.some(i=>initial.some(s=>readItem(i).entry.id===s.id) && (i.effects.size || Object.keys(i.flags??{}).length)))
      throw new Error('This Skill has native Item effects or flags. Transfer it to an Actor to retain those documents.')
    const key=crypto.randomUUID()
    await commitReceipt(from,key,'Transfer '+initial[0].name,()=>{
      const entries=attached(from,id),ids=new Set(entries.map(s=>s.id))
      if(JSON.stringify(entries)!==JSON.stringify(initial))throw new Error('The Skill or attachments changed. Reopen the transfer.')
      if(skills(to).some(s=>ids.has(s.id)))throw new Error('The recipient already has a Skill with this identity.')
      const docs=new Map()
      function edit(doc){
        if(!docs.has(doc))docs.set(doc,JSON.parse(doc.system.portable))
        return docs.get(doc)
      }
      const left=storedState(from,edit(from)),right=storedState(to,edit(to))
      if(combat()!==fighting)throw new Error('Combat changed. Review the transfer again.')
      let payer
      if(fighting){
        payer=payment.value==='from'?from:to
        if(currentScope(payer).state.ap===null)payer=payer.actor
        if(!payer?.isOwner || currentScope(payer).state.ap<1)throw new Error('The selected entity needs 1 AP.')
        storedState(payer,edit(payer)).ap=currentScope(payer).state.ap-1
      }
      const operations=[]
      const moving=from.documentName==='Actor'?from.items.filter(i=>i.type==='skill' && ids.has(readItem(i).entry.id)):[]
      if(from.documentName==='Item')edit(from).entry.entity.skills=skills(from).filter(s=>!ids.has(s.id))
      else operations.push({action:'delete',documentName:'Item',parent:from,ids:moving.map(i=>i.id)})
      if(to.documentName==='Item')edit(to).entry.entity.skills.push(...entries)
      else{
        const data=moving.length?moving.map(i=>i.toObject()):entries.map((s,i)=>itemSource(s,i))
        operations.push({action:'create',documentName:'Item',parent:to,keepId:true,data})
        for(const m of moving.filter(i=>readItem(i).entry.function==='Independent')){
          for(const scene of globalThis.game.scenes){
            const tokens=scene.tokens.filter(t=>t.getFlag('mutts','independentItem')===m.uuid)
            if(tokens.length)operations.push({action:'update',documentName:'Token',parent:scene,updates:tokens.map(t=>({_id:t.id,actorId:to.id,'flags.mutts.independentItem':to.uuid+'.Item.'+m.id}))})
          }
        }
      }
      for(const field of ['trackers','improvement']){
        const belongs=row=>ids.has(row.skillId)
        right[field].push(...left[field].filter(belongs))
        left[field]=left[field].filter(row=>!belongs(row))
      }
      const oldEffects=currentScope(from).state.effects,newEffects=currentScope(to).state.effects
      const own=e=>entries.some(s=>s.tags.some(t=>e.id==='auto:'+s.id+'/'+t.id))
      operations.push(...effectOperations(from,portableSources(oldEffects.filter(e=>!own(e)))),...effectOperations(to,portableSources([...newEffects,...oldEffects.filter(own)])))
      left.effects=[];right.effects=[]
      for(const [doc,data] of docs)if(doc!==from)operations.push(documentUpdate(doc,{'system.portable':JSON.stringify(data)}))
      return {changes:{'system.portable':JSON.stringify(edit(from))},operations,details:'Transferred to '+to.name+(payer?' · '+payer.name+' spent 1 AP':' · Outside Combat')}
    },to.uuid)
    dialog.close()
  })))
  showDialog(dialog)
}
