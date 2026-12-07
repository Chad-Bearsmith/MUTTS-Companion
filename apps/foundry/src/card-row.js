// A row follows the persisted receipt. Shared cards and pop-ups retain independent disclosure choices.
import {captureCardPosition} from './card-scroll.js'
import {el} from './controls.js'

const choices=new Map()
export function cardRow(key,label,applied,status='',pendingOpen=true){
  const node=el('details'),summary=el('summary'),title=el('strong',label),badge=el('small'),body=el('div')
  node.className='mc-action';body.className='mc-action-body'
  summary.dataset.cardAnchor=key
  summary.append(title,badge);node.append(summary,body)
  let prior
  function update(done,hint=''){
    done=Boolean(done)
    const restore=prior!==undefined && prior!==done?captureCardPosition(node):null
    if(prior!==done){
      const saved=choices.get(key)
      node.open=saved?.done===done?saved.open:!done&&pendingOpen
      choices.set(key,{done,open:node.open})
    }
    prior=done
    node.toggleAttribute('data-resolution-pending',!done)
    node.classList.toggle('mc-applied',done)
    badge.textContent=done?'✓ '+(hint||'Applied'):hint
    if(restore)restore(node.closest('.mutts-chat'))
  }
  function setOpen(open){
    node.open=open
    choices.set(key,{done:prior,open:node.open})
  }
  summary.onclick=event=>{event.preventDefault();setOpen(!node.open)}
  if(applied!==undefined)update(applied,status)
  else node.open=pendingOpen
  return {node,body,update,setOpen}
}

export function recordedOnCard(message,key){
  return Object.values(message.getFlag('mutts','history')??{}).some(entry=>entry.key===key)
}

export function receiptInfo(doc,key){
  return doc?.isOwner?doc.getFlag('mutts','cardReceipts')?.[key]:undefined
}
export function receiptLine(doc,key,fallback='Applied'){
  const record=receiptInfo(doc,key)
  const text=el('div');text.className='mc-inline-receipt'
  text.append(el('strong',record?.name??doc.name),el('small',record?.details||record?.label||fallback))
  if(record?.review)text.append(el('small',record.review))
  return text
}
