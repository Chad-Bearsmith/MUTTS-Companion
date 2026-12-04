// An Independent token represents the embedded Item, even though its TokenDocument
// carries a synthetic copy of the parent Actor.
export function sceneRecipients(board=globalThis.canvas, gm=globalThis.game.user.isGM, resolve=globalThis.fromUuidSync) {
  const recipients=new Map()
  for(const token of board?.scene?.tokens??[]){
    if(!gm && (token.hidden || !token.object?.isVisible))continue
    const link=token.getFlag('mutts','independentItem')
    const doc=link?resolve(link):token.actor
    if(!doc || (!gm && !doc.visible))continue
    if(link && (doc.documentName!=='Item' || doc.type!=='skill' || JSON.parse(doc.system.portable).entry.function!=='Independent'))continue
    if(!recipients.has(doc.uuid))recipients.set(doc.uuid,{doc,label:token.name??doc.name})
  }
  const rows=[...recipients.values()].sort((a,b)=>a.label.localeCompare(b.label))
  const counts=new Map()
  for(const row of rows)counts.set(row.label,(counts.get(row.label)??0)+1)
  const sequence=new Map()
  for(const row of rows)if(counts.get(row.label)>1){
    const index=(sequence.get(row.label)??0)+1
    sequence.set(row.label,index)
    row.label+=' ('+index+')'
  }
  return rows
}

// Range Tags belong to the roll snapshot, including any Tags added by Skill Stunting.
export function selfRange(ranges){
  return ranges.includes('Self Only') || (ranges.length > 0 && ranges.every(range=>range==='Self'))
}

export function targetsSelf(roll){
  if(!['Action','Reaction'].includes(roll?.fn))return false
  return roll.selfTarget ?? selfRange((roll.tags ?? []).filter(t=>t.startsWith('Range ')).map(t=>t.slice(6)))
}

export function rollRecipients(roll, board=globalThis.canvas, gm=globalThis.game.user.isGM, resolve=globalThis.fromUuidSync){
  const rows=sceneRecipients(board,gm,resolve)
  if(!targetsSelf(roll))return rows
  const uuid=roll.roller
  if(!uuid)return []
  const present=rows.find(row=>row.doc.uuid===uuid)
  if(present)return [present]
  const doc=resolve(uuid)
  if(!doc?.isOwner)return []
  if(doc.documentName!=='Actor' && !(doc.documentName==='Item' && doc.type==='skill' &&
    JSON.parse(doc.system.portable).entry.function==='Independent'))return []
  return [{doc,label:doc.name}]
}

// Foundry can change scene membership, sight and permissions while a chat card is open.
export function watchSceneRecipients(hooks){
  let pending=false
  function schedule(){
    if(pending)return
    pending=true
    globalThis.requestAnimationFrame(()=>{
      pending=false
      for(const view of document.querySelectorAll('div[data-scene-recipients], [data-scene-recipients][open]'))
        view.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
    })
  }
  for(const event of ['canvasReady','canvasTearDown','sightRefresh','updateUser','updateActor',
    'createToken','updateToken','deleteToken','createActiveEffect','updateActiveEffect','deleteActiveEffect',
    'createItem','updateItem','deleteItem'])hooks.on(event,schedule)
}
