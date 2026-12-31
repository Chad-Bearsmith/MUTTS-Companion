import {promptContent} from './card-content.js'
import {gmChoosesCritical,rollExpired,rollEncounter} from './roll-status.js'
import {button,el,sheetDialog} from './controls.js'
import {icon} from './icons.js'
import {captureCardPosition,preserveMessageReplacement,trackCardAction} from './card-scroll.js'
const panels=new Map()

// A completed row can still contain Add, receipt disclosure or other optional controls.
function hasPending(content){
  if(content.querySelector('[data-turn-review]'))return !!content.querySelector('[data-turn-pending]')
  return !!content.querySelector('[data-turn-pending],[data-resolution-pending]:not([data-effect-review])')
}

async function populate(message,panel,prepared){
  const revision=++panel.revision
  if(!message.visible || !message.isContentVisible){panel.dialog.close();return}
  const direct=prepared ?? promptContent(message)
  // Older messages may have only saved HTML, with no structured card data.
  const content=direct?.hasChildNodes() ? direct : (await message.renderHTML()).querySelector('.message-content')
  if(!panel.dialog.open || revision!==panel.revision || !message.isContentVisible || !message.visible)return
  content?.querySelector('[data-open-card]')?.remove()
  const card=content?.querySelector('.mutts-chat')
  if(card && content===direct)trackCardAction(card)
  if(content){
    const restore=captureCardPosition(panel.body)
    panel.body.replaceChildren(...content.childNodes)
    restore?.(panel.body)
  }
}

function addPendingLink(dialog,back){
  if(!back)return
  dialog.querySelector('[data-pending-back]')?.remove()
  const footer=el('footer')
  footer.dataset.pendingBack=''
  footer.className='actions'
  footer.append(button('‹ Pending Uses',()=>{dialog.close();return back()}))
  dialog.append(footer)
}

export async function openCardPrompt(message,automatic=false,back,existing,prepared){
  if(!message.visible || !message.isContentVisible)return
  const previous=panels.get(message.id)
  if(previous?.dialog.open){addPendingLink(previous.dialog,back);document.body.append(previous.dialog);previous.dialog.focus({preventScroll:true});return populate(message,previous,prepared)}
  const roll=message.getFlag('mutts','rollCard')
  const title=message.getFlag('mutts','groupRoll')?(message.getFlag('mutts','groupRoll').initiator?'Assisting Skill Roll':'Group Skill Roll'):roll?.name??message.getFlag('mutts','restrictionAction')?.title??'Resolve Card'
  const step=message.getFlag('mutts','movement')
  const dialog=existing??sheetDialog(step&&!step.effect?'Move':title),body=el('div')
  const panel={dialog,body,revision:0}
  panels.set(message.id,panel)
  // Rows can settle from either surface, including Actor updates with no ChatMessage edit.
  let wasPending=automatic
  const observer=new globalThis.MutationObserver(()=>{
    const pending=hasPending(body)
    if(!pending && wasPending && dialog.open)dialog.close()
    wasPending=pending
  })
  observer.observe(body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-resolution-pending','data-turn-pending']})
  dialog.dataset.muttsCard=message.id
  dialog.append(body)
  addPendingLink(dialog,back)
  dialog.onclose=()=>{observer.disconnect();if(panels.get(message.id)===panel)panels.delete(message.id);dialog.remove()}
  if(!existing){document.body.append(dialog);dialog.show()}
  await populate(message,panel,prepared)
}

export function addResolutionButton(message,card){
  if(!card.querySelector('button:enabled,select:enabled,input:enabled,[data-declared-destinations]') || card.querySelector('[data-open-card]'))return
  const launch=button('',()=>openCardPrompt(message))
  launch.innerHTML=icon('popout')
  launch.title='Open Resolution'
  launch.setAttribute('aria-label',launch.title)
  launch.dataset.openCard=''
  const result=card.querySelector(':scope > .mc-metrics') ?? card.querySelector(':scope > .mc-outcome') ?? card.querySelector(':scope > h3')
  // Target selection can hide or replace each effect summary. Keep the launch control outside them.
  const summary=!result && !card.querySelector('[data-scene-recipients]') && card.querySelector('summary')
  if(summary){
    // Standalone effect tasks use their disclosure summary as the heading.
    launch.addEventListener('click',event=>{event.preventDefault();event.stopPropagation()})
    summary.append(launch)
  }else{
    const anchor=result ?? card.firstElementChild
    const row=el('div')
    row.className='mc-resolution-line'
    anchor.before(row)
    row.append(anchor,launch)
  }
}

// A live Start of Turn review owns the award. A closed review or an
// unrelated turn must not swallow the normal Stamina resolution prompt.
export function reviewedAward(element){
  const key=element.querySelector('[data-stamina-award]')?.dataset.staminaAward
  return !!key && Array.from(document.querySelectorAll('dialog[open] [data-turn-review]'))
    .some(review=>review.dataset.turnReview===key)
}

export function registerCardPrompts(){
  async function openPending(message){
    const content=promptContent(message)
    if(content && hasPending(content) && !reviewedAward(content) &&
        content.querySelector('button:enabled,select:enabled,input:enabled,[data-declared-destinations]') &&
        !message.getFlag('mutts','movement')?.effect)await openCardPrompt(message,true,undefined,undefined,content)
  }
  const {Hooks,game}=globalThis
  Hooks.on('renderChatMessageHTML',(message,element)=>{
    if(!message.visible || !message.isContentVisible)return
    const content=element.querySelector('.message-content')
    if(!message.flags.mutts || !content?.querySelector('button,select,input,[data-declared-destinations]') || content.querySelector('[data-open-card]'))return
    let card=content.querySelector('.mutts-chat')
    if(!card){
      card=el('article')
      card.className='mutts-chat'
      card.append(...content.childNodes)
      content.append(card)
    }
    trackCardAction(card)
    preserveMessageReplacement(message,element)
    addResolutionButton(message,card)
  })
  Hooks.on('createChatMessage',async message=>{
    if(!message.visible || !message.isContentVisible || !message.flags.mutts)return
    if(message.getFlag('mutts','groupRoll') || message.getFlag('mutts','movement'))return
    const source=message.getFlag('mutts','promptSource')
    if(source?.kind==='flawEvents' || source?.kind==='turnPrompt' || message.getFlag('mutts','turnPrompt'))return
    const roll=message.getFlag('mutts','rollCard')
    const gmChoice=roll?.criticalChoiceRequired && (gmChoosesCritical(roll) || message.blind) && game.user.isActiveGM
    if(!gmChoice && !(source?source.assignee===game.user.id:message.isAuthor))return
    await openPending(message)
  })
  Hooks.on('updateChatMessage',(message,changes,options)=>{
    const panel=panels.get(message.id)
    if(panel)void populate(message,panel)
    else if(!options?.muttsRecoveredCritical && message.isAuthor && changes.flags?.mutts?.rollCard?.criticalChoice)void openPending(message)
  })
  // On cleanup, replace only rendered cards for this actor. Do not edit the
  // original messages (including messages owned by other players).
  async function retireCards(actor,ended){
    for(const message of game.messages){
      const roll=message.getFlag('mutts','rollCard')
      if(ended && rollEncounter(roll)!==ended)continue
      if(!roll?.roller || actor && (roll.roller!==actor.uuid && !roll.roller?.startsWith(actor.uuid+'.Item.')) || !rollExpired(roll))continue
      panels.get(message.id)?.dialog.close()
      const rows=document.querySelectorAll('.message[data-message-id="'+globalThis.CSS.escape(message.id)+'"] .message-content')
      if(!rows.length || !message.visible || !message.isContentVisible)continue
      const body=(await message.renderHTML()).querySelector('.message-content')
      if(body)for(const row of rows)row.replaceChildren(...Array.from(body.childNodes,n=>n.cloneNode(true)))
    }
  }
  Hooks.on('updateActor',(actor,changes)=>{
    if(changes.flags?.mutts?.cleanupRevision || changes.flags?.mutts?.combatEntry)void retireCards(actor)
  })
  Hooks.on('deleteActor',actor=>retireCards(actor))
  Hooks.on('deleteCombat',combat=>retireCards(undefined,combat.id))
  Hooks.on('deleteChatMessage',message=>panels.get(message.id)?.dialog.close())
}
