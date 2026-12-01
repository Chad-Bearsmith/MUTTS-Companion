// Keep roll-time names and native asset paths in history. Embedded sheet art can
// be 1 MiB, so resolve that image from the recorded roller when displaying chat.
export function rollerIdentity(doc,alias){
  const item=doc.documentName==='Item'
  const native=doc.img && doc.img!==doc.constructor.DEFAULT_ICON ? doc.img : null
  let portrait=native
  if(item || doc.getFlag?.('mutts','importedPortrait')===undefined){
    const stored=JSON.parse(doc.system?.portable || '{}')
    portrait=(item?stored.entry?.entity?.art:stored.sheet?.art)||native
  }
  return {name:item?doc.name:alias||doc.name,portrait}
}

export function snapshotIdentity(doc,alias){
  const identity=rollerIdentity(doc,alias)
  return identity.portrait?.startsWith('data:') ? {name:identity.name,sheetPortrait:true} : identity
}

export function visibleIdentity(roll,message){
  const saved=roll.identity
  if(saved && !saved.sheetPortrait)return saved
  const doc=roll.roller && globalThis.fromUuidSync(roll.roller)
  const live=doc && rollerIdentity(doc,message.speaker.alias)
  const fallback=roll.roller?.includes('.Item.') ? 'Independent Skill' : message.alias
  return {name:saved?.name||live?.name||fallback,portrait:live?.portrait}
}
