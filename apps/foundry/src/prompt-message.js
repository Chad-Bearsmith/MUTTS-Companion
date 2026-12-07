// An ordinary chat card carries a reference only. Owner-specific task data stays on the source.
import {documentUpdate} from './cleanup.js'
export function promptData(message,kind){
  if(!message)return
  const source=message.getFlag('mutts','promptSource')
  if(!source)return message.getFlag('mutts',kind) // Previously whispered cards.
  if(source.kind!==kind)return
  const doc=globalThis.fromUuidSync(source.uuid)
  if(doc?.isOwner && (globalThis.game.user.isGM || source.assignee===globalThis.game.user.id))
    return doc.getFlag('mutts','cardPrompts')?.[message.id]
}
export function registerPromptVisibility(){
  const {CONFIG,game}=globalThis
  CONFIG.ChatMessage.documentClass=class extends CONFIG.ChatMessage.documentClass{
    get visible(){
      const source=this.getFlag('mutts','promptSource')
      return super.visible && (!source || game.user.isGM || (source.assignee===game.user.id && globalThis.fromUuidSync(source.uuid)?.isOwner))
    }
  }
}
export async function postPrompt(doc,id,kind,payload,assignee,whisper=[]){
  await globalThis.foundry.documents.modifyBatch([
    documentUpdate(doc,{['flags.mutts.cardPrompts.'+id]:payload}),
    {action:'create',documentName:'ChatMessage',keepId:true,data:[{_id:id,whisper,speaker:{alias:'MUTTS'},
      content:'',flags:{mutts:{promptSource:{uuid:doc.uuid,kind,assignee}}}}]}
  ])
}
