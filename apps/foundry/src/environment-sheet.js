import { allowedInZone } from '@mutts/core/domain/environment'
import { captureSheetState, restoreSheetState } from './sheet-state.js'
import { IdentityEditor } from './identity.js'
import {createBackup,parseBackup} from '@mutts/core/domain/backup'
import {zoneRecord} from './zone-exchange.js'
import {downloadBackup} from './exchange-file.js'
import {effectDisplayName} from '@mutts/core/domain/bound-name'
import {corePin} from '@mutts/core/library/official-rules'
import {effectTagTarget} from '@mutts/core/library/skill-totals'
import {skillTargets} from '@mutts/core/library/automatic-play'
import {availableSkills} from '@mutts/core/library/shared-skills'
import {exportActor,readItem,reference} from './exchange.ts'
import {portraitDialog} from './play-sheet.js'
import {sheetElement} from './sheet-shell.js'
import {sceneRecipients} from './scene-recipients.js'
import {conditionPicker,conditionBinding} from './condition-picker.js'
import {button,el,field,promptActions,sheetDialog,showDialog} from './controls.js'
import {isZone,memberKey,zoneSources,zoneCondition} from './environment.js'
import {sameCondition} from './magnitude.ts'

function participants(zone){
  const members=new Map()
  for(const row of sceneRecipients()){
    const doc=row.doc
    if(doc.isOwner || globalThis.game.user.isGM)members.set(memberKey(doc.uuid),{uuid:doc.uuid,name:row.label})
  }
  for(const [key,uuid] of Object.entries(zone.system.members)){
    const doc=globalThis.fromUuidSync(uuid)
    if((doc?.visible || globalThis.game.user.isGM) && !members.has(key))members.set(key,{uuid,name:doc?.name??'Unavailable Participant'})
  }
  return [...members].map(([key,row])=>({...row,key,checked:Boolean(zone.system.members[key])})).sort((a,b)=>a.name.localeCompare(b.name))
}

function addCondition(zone,kind){
  const dialog=sheetDialog('Add Environmental '+kind,zone.name)
  const controls=el('div'),bindings=el('div')
  let chosen,read=()=>({})
  const targets=[...skillTargets([]),...reference.tags.filter(t=>t.category!=='Function').map(t=>({id:effectTagTarget({reference:{...corePin,definitionId:t.id},variables:[]}),label:t.label,category:t.category,detail:'Tag'}))]
  const choices=new Map(targets.map(t=>[t.id,t]))
  for(const {doc} of sceneRecipients()){
    if(!doc.isOwner)continue
    const independent=doc.documentName==='Item'?readItem(doc).entry:undefined
    const skills=exportActor(doc.actor??doc).characters[0].sheet.skills
    for(const t of skillTargets(availableSkills(skills,independent),independent))choices.set(t.id,t)
  }
  conditionPicker(controls,kind,def=>{chosen=def;read=conditionBinding(bindings,def,[...choices.values()],zoneSources(zone));save.disabled=!def},allowedInZone)
  dialog.append(controls,bindings)
  const input=field(dialog,'Magnitude',1,'number');input.min='1'
  const save=button('Add '+kind,async()=>{
    if(!chosen || !zone.isOwner)return
    const entry=zoneCondition(chosen,input.valueAsNumber,read())
    const prior=zoneSources(zone).find(e=>sameCondition(e,entry))
    if(prior)throw new Error('This effect is already on the zone. Adjust its Magnitude on the sheet.')
    await zone.update({['system.conditions.'+crypto.randomUUID()]:entry});dialog.close()
  })
  save.disabled=true;dialog.append(promptActions(dialog,save));showDialog(dialog)
}

export function registerEnvironment(){
  const {foundry,CONFIG,Hooks}=globalThis,F=foundry.data.fields
  CONFIG.Actor.dataModels.environment=class extends foundry.abstract.TypeDataModel{
    static defineSchema(){return {art:new F.StringField({nullable:true,initial:null}),coverage:new F.ObjectField(),interactible:new F.BooleanField({label:'Interactable'}),conditions:new F.ObjectField({validate:conditions=>Object.values(conditions).every(e=>e?.catalog && allowedInZone(e.catalog.definitionId))}),members:new F.ObjectField()}}
  }
  class EnvironmentSheet extends foundry.applications.sheets.ActorSheetV2{
    static DEFAULT_OPTIONS={classes:['mutts-actor','mutts-environment'],tag:'div',position:{width:780,height:580},window:{resizable:true}}
    identityEditor = new IdentityEditor(this)
    async _renderHTML(){
      const doc=this.document,people=participants(doc)
      const groups=['Bane','Boon'].map(kind=>({kind,rows:zoneSources(doc).filter(e=>e.kind===kind).map(e=>({...e,label:effectDisplayName(e)})).sort((a,b)=>a.label.localeCompare(b.label))}))
      const defaults=doc.constructor.getDefaultArtwork(doc._source)
      const portrait=doc.img===defaults.img?null:doc.img
      const root=await sheetElement('environment',{name:doc.name,portrait,kind:'Environmental Zone',editable:this.isEditable && doc.isOwner,groups,people,count:people.filter(p=>p.checked).length,
        zones:[1,2,3,4,5].map(n=>({n,checked:doc.system.coverage[n]})),interactable:doc.system.interactible})
      if(doc.isOwner)root.querySelector('[data-zone-export]').append(button('Export Environmental Zone',async()=>{
        const backup=createBackup([],undefined,undefined,[await zoneRecord(doc)])
        downloadBackup(parseBackup(JSON.stringify(backup)),doc.name)
      }))
      this.identityEditor.bind(root)
      root.onchange=async e=>{
        const input=e.target,d=input.dataset
        if(!doc.isOwner||!this.isEditable)return
        let changes
        if(d.member)changes=input.checked?{['system.members.'+memberKey(d.member)]:d.member}:{['system.members.-='+memberKey(d.member)]:null}
        else if(d.zone)changes={['system.coverage.'+d.zone]:input.checked}
        else if(input.hasAttribute('data-interactable'))changes={'system.interactible':input.checked}
        if(changes)await doc.update(changes)
      }
      root.onclick=async e=>{
        const b=e.target.closest('button');if(!b||!doc.isOwner||!this.isEditable)return
        if(b.hasAttribute('data-art')){portraitDialog(this);return}
        if(b.dataset.add){addCondition(doc,b.dataset.add);return}
        if(b.dataset.step){
          b.disabled=true
          try{
            const id=b.dataset.source,source=doc.system.conditions[id]
            if(!source)return
            const next=source.current+Number(b.dataset.step)
            if(!Number.isSafeInteger(next))throw new Error('Magnitude out of range.')
            await doc.update(next>0?{['system.conditions.'+id+'.current']:next}:{['system.conditions.-='+id]:null})
          }catch(err){globalThis.ui.notifications.error(err.message)}finally{b.disabled=false}
        }
      }
      return root
    }
    _replaceHTML(root,content){
      const state=captureSheetState(content.querySelector('.mutts-desk'))
      content.replaceChildren(root)
      restoreSheetState(root,state)
    }
  }
  foundry.applications.apps.DocumentSheetConfig.registerSheet(CONFIG.Actor.documentClass,'mutts',EnvironmentSheet,{types:['environment'],makeDefault:true,label:'Environmental Zone'})
  Hooks.on('preCreateToken',token=>{if(isZone(token.baseActor??globalThis.game.actors.get(token.actorId)))token.updateSource({actorLink:true})})
  Hooks.on('preUpdateToken',(token,change)=>{if(isZone(globalThis.game.actors.get(change.actorId??token.actorId)) && (change.actorLink===false||change.actorId))change.actorLink=true})
  Hooks.on('preUpdateActor',(actor,change)=>{if(isZone(actor)&&change.prototypeToken)change.prototypeToken.actorLink=true})
  Hooks.on('preCreateCombatant',c=>{if(isZone(c.actor??globalThis.game.actors.get(c.actorId)))return false})
  const refresh=(zonesOnly=false)=>{
    for(const app of foundry.applications.instances.values())if(app.rendered && (isZone(app.document)||!zonesOnly && app.element?.classList.contains('mutts-actor')))app.render()
  }
  for(const hook of ['updateActor','deleteActor'])Hooks.on(hook,doc=>{if(isZone(doc))refresh()})
  for(const hook of ['createToken','deleteToken','canvasReady'])Hooks.on(hook,()=>refresh(true))
}
