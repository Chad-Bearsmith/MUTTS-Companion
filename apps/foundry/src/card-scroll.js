// Capture each mounted view separately. The same message can be scrolled to
// different effects in the sidebar, native chat pop-out and resolution dialog.
const selector='[data-card-anchor]'
const lastAction=new WeakMap()

export function trackCardAction(card){
  card.addEventListener('click',event=>{
    const target=event.target.closest('button')
    if(target)lastAction.set(card,target)
  },true)
}

function scrollParent(node){
  for(let parent=node.parentElement;parent;parent=parent.parentElement){
    if(/^(auto|scroll|overlay)$/.test(globalThis.getComputedStyle(parent).overflowY))return parent
  }
}

export function captureCardPosition(view){
  const card=view.closest('.mutts-chat')??view.querySelector('.mutts-chat')
  if(!card?.isConnected)return
  const root=scrollParent(card)
  if(!root)return
  // A training receipt grows in place. Follow it only for readers already at the bottom.
  if(card.classList.contains('mc-training')) {
    if(root.scrollHeight-root.clientHeight-root.scrollTop<=2)return ()=>{root.scrollTop=root.scrollHeight}
    return
  }
  if(root.scrollHeight<=root.clientHeight)return
  const viewport=root.getBoundingClientRect(),rect=card.getBoundingClientRect()
  const top=Math.max(viewport.top,0),bottom=Math.min(viewport.bottom,globalThis.innerHeight)
  if(rect.bottom<=top || rect.top>=bottom || bottom<=top)return
  const visible=node=>{
    const box=node?.getBoundingClientRect()
    return box?.height>0 && box.bottom>top && box.top<bottom
  }
  const action=lastAction.get(card)
  const row=visible(action)?action.closest('[data-card-anchor],details.mc-action'):null
  const anchors=Array.from(card.querySelectorAll(selector))
  const reading=()=>anchors.find(node=>visible(node) && node.getBoundingClientRect().top>=top)??anchors.find(visible)
  const anchor=row?.matches(selector)?row:row?.querySelector(':scope > summary')??reading()
  if(!anchor)return
  const group=anchor.closest('details.mc-action')?.querySelector(':scope > summary')
  const keys=[anchor.dataset.cardAnchor,group?.dataset.cardAnchor].filter(Boolean)
  const offset=anchor.getBoundingClientRect().top-viewport.top
  return replacement=>{
    if(!root.contains(replacement))return
    const anchors=replacement.querySelectorAll(selector)
    for(const key of keys){
      const match=Array.from(anchors).find(node=>node.dataset.cardAnchor===key && node.checkVisibility() && node.getBoundingClientRect().height)
      if(match){
        const box=match.getBoundingClientRect()
        // A short receipt replaces a potentially much taller recipient form.
        const target=offset+box.height<=top-viewport.top?top-viewport.top:offset
        const delta=box.top-root.getBoundingClientRect().top-target
        if(Math.abs(delta)>1)root.scrollTop+=delta
        return
      }
    }
  }
}

export function preserveMessageReplacement(message,element){
  // renderHTML also produces detached copies for dialogs. Only the copy
  // actually inserted into an existing message's log may restore its position.
  const mounted=document.querySelectorAll('.message[data-message-id="'+globalThis.CSS.escape(message.id)+'"]')
  for(const existing of mounted){
    const restore=captureCardPosition(existing)
    if(!restore)continue
    const parent=existing.parentElement
    globalThis.requestAnimationFrame(()=>{
      if(!existing.isConnected && element.parentElement===parent)restore(element)
    })
  }
}
