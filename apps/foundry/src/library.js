import { libraryChoices, selectionName } from '@mutts/core/library/library-selection'
import { chooseLibrary } from './library-choice.js'
import {digest,zoneId,zoneRecord} from './zone-exchange.js'
import { newArtwork, updatedArtwork } from './import-art.js'
// World-level exchange. Portable UUIDs identify Companion records; Foundry IDs own links and permissions.
import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import { actorRecord, duplicateLibraryRecords, previewLibrary, readEffects, readItem } from './exchange.ts'
import { documentUpdate, effectOperations } from './cleanup.js'
import { downloadBackup } from './exchange-file.js'

const meta = doc => doc.getFlag('mutts','library') ?? {}
const order = doc => Math.max(0,doc.sort ?? 0)
const ordinal = row => meta(row.doc).index ?? Number.MAX_SAFE_INTEGER
function requireGM() {
  if (!globalThis.game.user.isGM) throw new Error('A GM must run library exchange.')
}
async function folderIdentity(doc, tab) {
  const flag=meta(doc)
  if (flag.tab===tab && flag.id) return flag.id
  const hex=await digest([globalThis.game.world.id,doc.id,tab].join('/'))
  return [hex.slice(0,8),hex.slice(8,12),'4'+hex.slice(13,16),'8'+hex.slice(17,20),hex.slice(20,32)].join('-')
}
async function directory() {
  const game=globalThis.game
  const folders=new Map(), native=new Map()
  for(const doc of game.folders.filter(f=>f.type==='Actor' || f.type==='Item')){
    const tabs=doc.type==='Item'?['skills','flaws']:['character','enemy','environment']
    for(const tab of tabs){
      const id=await folderIdentity(doc,tab)
      const row={doc,id,tab}
      if(folders.has(id))throw new Error('Two folders share a Companion identity. Resolve the duplicate before exchanging a library.')
      folders.set(id,row)
      native.set(doc.id+'/'+tab,row)
    }
  }
  const actors=await Promise.all(game.actors.contents.filter(doc=>['character','enemy','environment'].includes(doc.type)).map(async doc=>{
    if(doc.type==='environment')return {doc,id:await zoneId(doc),tab:doc.type}
    let id
    try {id=JSON.parse(doc.system.portable).character.id} catch { /* An unreadable sheet can still be identified by name in export review. */ }
    return {doc,id,tab:doc.type}
  }))
  // Only world Items participate here. Actor-owned Items travel with their Actor.
  const items=game.items.contents.filter(doc=>['skill','flaw'].includes(doc.type)).map(doc=>{
    let id
    try {id=JSON.parse(doc.system.portable).entry.id} catch { /* Warn if selected for export. */ }
    return {doc,id,tab:doc.type+'s'}
  })
  const byId=new Map()
  for(const row of [...actors,...items]){
    if(!row.id)continue
    const list=byId.get(row.id)??[]
    list.push(row)
    byId.set(row.id,list)
  }
  // Match the stable export identities of native duplicates as well. Never
  // choose between multiple documents sharing the original portable ID.
  for(const row of items){
    if(byId.get(row.id)?.length>1){
      const alias=await folderIdentity(row.doc,'standalone-'+row.tab)
      if(!byId.has(alias))byId.set(alias,[row])
    }
  }
  return {folders,native,actors,byId,items}
}
function parentOf(row,world) {
  const flag=meta(row.doc)
  if(!row.doc.folder && flag.tab===row.tab && flag.overflowParent) return world.folders.get(flag.overflowParent)
  return world.native.get(row.doc.folder?.id+'/'+row.tab)
}
function replaceActor(actor, source, destination) {
  const token=source.prototypeToken
  const ops=[documentUpdate(actor,{name:source.name,'system.portable':source.system.portable,
    ...(token && {'prototypeToken.actorLink':token.actorLink,'prototypeToken.appendNumber':token.appendNumber}),...destination}),
    ...effectOperations(actor,readEffects([],source.effects))]
  const pending=new Map(source.items.map(item=>[JSON.parse(item.system.portable).entry.id,item]))
  const updates=[], ids=[]
  for(const item of actor.items){
    const id=readItem(item).entry.id
    const next=pending.get(id)
    if(!next){ids.push(item.id);continue}
    if(item.type!==next.type)throw new Error('A Skill and Flaw share a conflicting identity on '+actor.name+'.')
    pending.delete(id)
    updates.push({_id:item.id,name:next.name,sort:next.sort,'system.portable':next.system.portable})
    ops.push(...effectOperations(item,readEffects([],next.effects)))
  }
  const itemOp={documentName:'Item',parent:actor}
  if(ids.length)ops.push({...itemOp,action:'delete',ids})
  if(updates.length)ops.push({...itemOp,action:'update',updates})
  if(pending.size)ops.push({...itemOp,action:'create',data:[...pending.values()]})
  return ops
}
function matches(world,id){return world.byId.get(id)??[]}
function checkParents(id,parents){
  const chain=new Set()
  while(id){
    if(chain.has(id))throw new Error('These folder changes would create a cycle. Review the parent folders.')
    chain.add(id)
    id=parents.get(id)
  }
}
function snapshot(doc){return doc && JSON.stringify(doc.toObject())}
function stale(){throw new Error('The directory changed. Reopen the library preview.')}

export async function libraryImport(text,fileName) {
  requireGM()
  const library=previewLibrary(text),world=await directory()
  const incoming=new Map(),options=[],rows=[]
  for(const [index,f] of library.folders.entries()){
    const existing=world.folders.get(f.id)
    if(existing && existing.tab!==f.tab)throw new Error('Folder type conflict for '+f.name+'.')
    // A native folder can serve both tabs. Never replace shared directory settings.
    const shared=existing && meta(existing.doc).id!==f.id
    const changed=existing && (existing.doc.name!==f.name || (parentOf(existing,world)?.id ?? null)!==f.folderId || order(existing.doc)!==f.order)
    options.push({...f,folder:true,updateFolder:changed && !shared,
      description:changed?'Reuse · '+existing.doc.name:undefined})
    incoming.set(f.id,{f,index,existing,original:snapshot(existing?.doc),
      nativeId:existing?.doc.id ?? (await digest('mutts/folder/'+f.id)).slice(0,16)})
  }
  for(const [index,preview] of [...library.sheets,...library.zones,...library.items].entries()){
    const {record,item,actor}=preview,found=matches(world,record.id),existing=found[0]?.doc
    const kind=item?'Item':'Actor'
    const conflict=found.length>1?'Multiple matches':existing && existing.type!==(item??actor).type?'Document type differs':''
    const match=existing && !conflict ? {name:existing.name} : undefined
    options.push({id:record.id,name:record.name,tab:item?item.type+'s':actor.type,
      folderId:record.placement?.folderId ?? null,order:record.placement?.order ?? index,
      blocked:!!conflict,match,description:conflict,warnings:preview.warnings})
    rows.push({preview,index,conflict,found:found.map(r=>r.doc.id),original:snapshot(existing),
      nativeId:existing?.id ?? (await digest('mutts/'+kind.toLowerCase()+'/'+record.id)).slice(0,16)})
  }
  const commit=async(ids,_entries,_scope,updates,{copies,replacements})=>{
    requireGM()
    const folders=new Map([...incoming].filter(([id])=>ids.has(id)))
    // Resolve any image files before rechecking the directory and assembling the atomic update.
    const prepared=copies.size ? duplicateLibraryRecords(library,copies) : null
    const selected=[]
    for(const row of rows){
      const id=row.preview.record.id
      if(!ids.has(id))continue
      if(row.conflict)stale()
      const preview=prepared?.[row.index] ?? row.preview
      if(copies.has(id)){
        const kind=preview.item?'item':'actor'
        const nativeId=(await digest('mutts/'+kind+'/'+preview.record.id)).slice(0,16)
        selected.push({...row,preview,nativeId,found:[],original:undefined})
      }else{
        if(!!row.found.length!==replacements.has(id))stale()
        selected.push({...row,preview})
      }
    }
    for(const row of selected){
      if(row.preview.item)continue
      const existing=globalThis.game.actors.get(row.nativeId)
      const {actor,record}=row.preview
      const art=actor.type==='environment'?record.art:record.sheet.art
      row.artwork=existing && row.found.length ? await updatedArtwork(existing,actor,art) : await newArtwork(art,actor.prototypeToken)
    }
    const current=await directory(),ops=[]
    // Build the hierarchy parent-first. Keep the logical parent across Foundry's native depth limit.
    const pending=new Map(folders),locations=new Map()
    while(pending.size){
      let progress=false
      for(const [id,row] of pending){
        const {f,index,existing,nativeId}=row
        const parent=locations.get(f.folderId)
        if(f.folderId && !parent)continue
        const now=current.folders.get(id)?.doc
        if(now?.id!==existing?.doc.id || snapshot(now)!==row.original)stale()
        if(!now && globalThis.game.folders.has(nativeId))stale()
        const overflow=parent && parent.depth>=globalThis.CONST.FOLDER_MAX_DEPTH
        const folder=overflow?null:parent?.id??null
        const data={name:f.name,folder,sort:f.order,sorting:'m',type:['skills','flaws'].includes(f.tab)?'Item':'Actor',
          flags:{mutts:{library:{id,tab:f.tab,index,fileName,overflowParent:overflow?f.folderId:null}}}}
        if(!now)ops.push({action:'create',documentName:'Folder',keepId:true,data:[{...data,_id:nativeId}]})
        else if(updates.has(id))ops.push(documentUpdate(now,data))
        locations.set(id,{id:nativeId,depth:now&&!updates.has(id)?now.ancestors.length+1:folder?parent.depth+1:1})
        pending.delete(id);progress=true
      }
      if(!progress)throw new Error('Invalid folder hierarchy.')
    }
    // Updating only some parents can produce a cycle even when both original trees are valid.
    const parents=new Map()
    for(const row of current.folders.values())parents.set(row.id,parentOf(row,current)?.id)
    for(const [id,row] of folders)if(!row.existing||updates.has(id))parents.set(id,row.f.folderId)
    for(const id of folders.keys())checkParents(id,parents)

    for(const {preview,index,found,original,nativeId,artwork} of selected){
      const {record,actor}=preview,currentMatches=matches(current,record.id)
      const now=currentMatches[0]?.doc
      if(currentMatches.length!==found.length || now?.id!==found[0] || snapshot(now)!==original)stale()
      const destination={folder:locations.get(record.placement?.folderId)?.id??null,sort:record.placement?.order??0,
        'flags.mutts.library':{fileName,index,unplaced:!record.placement}}
      if(preview.item){
        const {item}=preview
        if(now){
          ops.push(documentUpdate(now,{...destination,name:item.name,'system.portable':item.system.portable}))
        }else{
          if(globalThis.game.items.has(nativeId))stale()
          const data={...item,_id:nativeId,folder:destination.folder,flags:{mutts:{library:destination['flags.mutts.library']}}}
          ops.push({action:'create',documentName:'Item',keepId:true,data:[data]})
        }
      }else if(now && actor.type==='environment'){
        const changes={...destination,...artwork,name:actor.name,'flags.mutts.zoneId':record.id,'system.interactible':record.interactible}
        for(const field of ['conditions','coverage']){
          changes['system.'+field]=globalThis.foundry.utils.diffObject(now.system[field],actor.system[field],{bidirectional:true})
        }
        ops.push(documentUpdate(now,changes))
      }else if(now)ops.push(...replaceActor(now,actor,{...destination,...artwork}))
      else{
        if(globalThis.game.actors.has(nativeId))stale()
        const data={...actor,...artwork,_id:nativeId,folder:destination.folder,sort:destination.sort,
          flags:{mutts:{...actor.flags?.mutts,...artwork.flags?.mutts,library:destination['flags.mutts.library']}}}
        ops.push({action:'create',documentName:'Actor',keepId:true,data:[data]})
      }
    }
    if(ops.length)await globalThis.foundry.documents.modifyBatch(ops)
    globalThis.ui.notifications.info(ops.length?'Library import complete.':'All matches skipped.')
  }
  const savedNames=[...world.actors,...world.items].map(row=>row.doc.name)
  return chooseLibrary('Import Sheets & Library','World Library',{filename:fileName,nodes:libraryChoices(options),savedNames,commit})
}

export async function libraryExport() {
  requireGM()
  const world=await directory()
  const records=[...world.actors,...world.items]
  const scopes=new Set([...records,...world.folders.values()].map(row=>meta(row.doc).fileName).filter(Boolean))
  const tabsByFolder=new Map()
  function addTab(row){
    while(row && !tabsByFolder.get(row.doc.id)?.has(row.tab)){
      const tabs=tabsByFolder.get(row.doc.id)??new Set()
      tabs.add(row.tab);tabsByFolder.set(row.doc.id,tabs)
      row=parentOf(row,world)
    }
  }
  for(const a of records)addTab(world.native.get(a.doc.folder?.id+'/'+a.tab))
  for(const f of world.folders.values())if(meta(f.doc).tab===f.tab)addTab(f)
  // Empty untyped folders need one home. Visit children first to avoid empty copies of their parents.
  const parents=new Set([...world.folders.values()].map(f=>f.doc.folder?.id))
  for(const f of world.folders.values())if(!parents.has(f.doc.id) && !tabsByFolder.has(f.doc.id))
    addTab(world.native.get(f.doc.id+(f.doc.type==='Item'?'/skills':'/character')))
  const folders=[...world.folders.values()].filter(f=>tabsByFolder.get(f.doc.id)?.has(f.tab))
  const key=row=>row.doc.documentName+'/'+row.tab+'/'+row.doc.id
  const nodes=libraryChoices([...folders,...records].map(row=>({
    id:key(row), name:row.doc.name, tab:row.tab, order:order(row.doc), file:meta(row.doc).fileName,
    folder:row.doc.documentName==='Folder', folderId:parentOf(row,world) ? key(parentOf(row,world)) : null,
  })))
  const commit=async(ids,_entries,scope)=>{
    requireGM()
    const current=await directory()
    const selected=new Map(),sheets=[],zones=[],entries=[]
    function include(row){
      const chain=new Set()
      while(row){
        if(chain.has(row.id))throw new Error('The selected folders contain a cycle.')
        if(selected.has(row.id))return
        chain.add(row.id);selected.set(row.id,row)
        row=parentOf(row,current)
      }
    }
    for(const f of folders.filter(r=>ids.has(key(r)))){
      const now=current.folders.get(f.id)
      if(now?.doc.id!==f.doc.id)stale()
      include(now)
    }
    for(const a of world.actors.filter(r=>ids.has(key(r))).sort((a,b)=>ordinal(a)-ordinal(b))){
      if(!globalThis.game.actors.has(a.doc.id))stale()
      let record
      try {record=a.tab==='environment'?await zoneRecord(a.doc):actorRecord(a.doc)} catch(error){throw new Error(a.doc.name+': '+error.message,{cause:error})}
      const folder=current.native.get(a.doc.folder?.id+'/'+a.tab)
      include(folder)
      if(!meta(a.doc).unplaced || folder || order(a.doc))record.placement={folderId:folder?.id??null,order:order(a.doc)}
      else delete record.placement
      if(a.tab==='environment')zones.push(record);else sheets.push(record)
    }
    // Native Duplicate copies the portable ID too. Keep the oldest identity and give each
    // duplicate a stable export identity, even when only that duplicate is selected.
    const chosen=new Map(world.items.filter(r=>ids.has(key(r))).map(r=>[r.doc.id,r.doc]))
    const seen=new Set([...sheets,...zones].map(row=>row.id))
    for(const {doc,tab} of current.items.sort((a,b)=>(a.doc._stats?.createdTime??0)-(b.doc._stats?.createdTime??0)||a.doc.id.localeCompare(b.doc.id))){
      if(!chosen.has(doc.id)){
        try {seen.add(JSON.parse(doc.system.portable).entry.id)} catch { /* Skip unreadable unselected Items. */ }
        continue
      }
      if(chosen.get(doc.id)!==doc)stale()
      chosen.delete(doc.id)
      let entry
      try {entry=readItem(doc).entry} catch(error){throw new Error(doc.name+': '+error.message,{cause:error})}
      if(seen.has(entry.id))entry.id=await folderIdentity(doc,'standalone-'+tab)
      seen.add(entry.id)
      const folder=parentOf({doc,tab},current)
      include(folder)
      const placed=!meta(doc).unplaced || folder || order(doc)
      entries.push({entry,...(placed && {placement:{folderId:folder?.id??null,order:order(doc)}})})
    }
    if(chosen.size)stale()
    const folderRecords=[...selected.values()].sort((a,b)=>ordinal(a)-ordinal(b)).map(f=>({
      id:f.id,name:f.doc.name,tab:f.tab,folderId:parentOf(f,current)?.id??null,order:order(f.doc)
    }))
    const backup=createBackup(sheets,undefined,folderRecords,zones,entries)
    parseBackup(JSON.stringify(backup))
    downloadBackup(backup,selectionName(nodes,ids,scope))
  }
  return chooseLibrary('Export Library','World Library',{nodes,scopes:[...scopes],commit})
}
