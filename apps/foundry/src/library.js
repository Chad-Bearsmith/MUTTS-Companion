import { newArtwork, updatedArtwork } from './import-art.js'
// World-level exchange. Portable UUIDs identify Companion records; Foundry IDs own links and permissions.
import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import { actorRecord, previewLibrary, readEffects, readItem } from './exchange.ts'
import { documentUpdate, effectOperations } from './cleanup.js'
import { button, el, sheetDialog, showDialog } from './controls.js'
import { downloadBackup } from './exchange-file.js'

const meta = doc => doc.getFlag('mutts','library') ?? {}
const order = doc => Math.max(0,doc.sort ?? 0)
const ordinal = row => meta(row.doc).index ?? Number.MAX_SAFE_INTEGER
function requireGM() {
  if (!globalThis.game.user.isGM) throw new Error('A GM must run library exchange.')
}
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256',new globalThis.TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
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
  for(const doc of game.folders.filter(f=>f.type==='Actor')){
    for(const tab of ['character','enemy']){
      const id=await folderIdentity(doc,tab)
      const row={doc,id,tab}
      if(folders.has(id))throw new Error('Two Actor folders share a Companion identity. Resolve the duplicate before exchanging a library.')
      folders.set(id,row)
      native.set(doc.id+'/'+tab,row)
    }
  }
  const actors=game.actors.contents.filter(doc=>['character','enemy'].includes(doc.type)).map(doc=>{
    let id
    try {id=JSON.parse(doc.system.portable).character.id} catch { /* An unreadable sheet can still be identified by name in export review. */ }
    return {doc,id,tab:doc.type}
  })
  const byId=new Map()
  for(const actor of actors){
    const list=byId.get(actor.id)??[]
    list.push(actor)
    byId.set(actor.id,list)
  }
  return {folders,native,actors,byId}
}
function parentOf(row,world) {
  const flag=meta(row.doc)
  if(!row.doc.folder && flag.tab===row.tab && flag.overflowParent) return world.folders.get(flag.overflowParent)
  return world.native.get(row.doc.folder?.id+'/'+row.tab)
}
function section(dialog,title) {
  const list=el('fieldset')
  list.className='library-list'
  list.append(el('legend',title))
  dialog.append(list)
  return list
}
function choice(parent,label,checked,disabled=false) {
  const line=el('label'),input=el('input')
  input.type='checkbox'
  input.checked=checked
  input.disabled=disabled
  line.append(input,document.createTextNode(label))
  parent.append(line)
  return input
}
function footer(dialog,label,commit) {
  for(const list of dialog.querySelectorAll('.library-list')){
    const labels=[...list.querySelectorAll('label')].sort((a,b)=>a.textContent.localeCompare(b.textContent))
    for(const label of labels)list.append(label)
  }
  const actions=el('div')
  actions.className='actions'
  const apply=button(label,async()=>{requireGM();await commit();dialog.close()})
  apply.className='primary'
  actions.append(button('Cancel',()=>dialog.close()),apply)
  dialog.append(actions)
  showDialog(dialog)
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
function trail(id,getParent,getName){
  const chain=new Set(),names=[]
  while(id){
    if(chain.has(id))throw new Error('These folder changes would create a cycle. Review the parent folders.')
    chain.add(id)
    names.push(getName(id))
    id=getParent(id)
  }
  return names.reverse().join(' / ')
}
function worldPath(row,world){
  return trail(row?.id,id=>parentOf(world.folders.get(id),world)?.id,id=>world.folders.get(id).doc.name)
}
const tabLabel=tab=>tab==='enemy'?'Enemies':'Characters'
function snapshot(doc){return doc && JSON.stringify(doc.toObject())}
function stale(){throw new Error('The Actors directory changed. Reopen the library preview.')}

export async function libraryImport(text,fileName) {
  requireGM()
  const library=previewLibrary(text),world=await directory()
  const dialog=sheetDialog('Import Companion Library',fileName)
  dialog.append(el('small',library.sheets.length+' Sheets · '+library.folders.length+' Folders'))
  const folderList=section(dialog,'Folders')
  const folders=new Map()
  const byFolder=new Map(library.folders.map(f=>[f.id,f]))
  const path=id=>trail(id,key=>byFolder.get(key).folderId,key=>byFolder.get(key).name)
  for(const [index,f] of library.folders.entries()){
    const existing=world.folders.get(f.id)
    if(existing && existing.tab!==f.tab)throw new Error('Folder type conflict for '+f.name+'.')
    // A native folder can serve both tabs. Reuse it without replacing its shared directory settings.
    const shared=existing && meta(existing.doc).id!==f.id
    const label=(existing?(shared?'Reuse':'Update'):'Create')+' · '+tabLabel(f.tab)+' / '+path(f.id)
    const box=choice(folderList,label,!existing,Boolean(shared)||!existing)
    folders.set(f.id,{f,index,existing,box,original:snapshot(existing?.doc),
      nativeId:existing?.doc.id ?? (await digest('mutts/folder/'+f.id)).slice(0,16)})
  }
  const sheetList=section(dialog,'Sheets')
  const rows=[]
  for(const [index,preview] of library.sheets.entries()){
    const {record,actor}=preview,found=matches(world,record.id),existing=found[0]?.doc
    const conflict=found.length>1?'Multiple matching Actors':existing && existing.type!==actor.type?'Actor type differs':''
    const box=choice(sheetList,(conflict?'Skip · '+conflict:existing?'Replace':'Create')+' · '+[tabLabel(actor.type),path(record.placement?.folderId),record.name].filter(Boolean).join(' / '),!existing,Boolean(conflict))
    rows.push({preview,index,found:found.map(r=>r.doc.id),original:snapshot(existing),box,
      nativeId:existing?.id ?? (await digest('mutts/actor/'+record.id)).slice(0,16)})
  }
  const warnings=new Set(library.sheets.flatMap(p=>p.warnings))
  for(const message of warnings)dialog.append(el('p',message))
  const notice=el('p','Replacing a sheet overwrites its character build and play state.')
  const updateNotice=()=>{notice.hidden=!rows.some(row=>row.found.length && row.box.checked)}
  sheetList.addEventListener('change',updateNotice);updateNotice();dialog.append(notice)
  footer(dialog,'Import Selected',async()=>{
    // Resolve any image files before rechecking the directory and assembling the atomic update.
    const selected=rows.filter(row=>row.box.checked)
    for(const row of selected){
      const existing=globalThis.game.actors.get(row.nativeId)
      const {actor,record}=row.preview
      row.artwork=existing && row.found.length ? await updatedArtwork(existing,actor,record.sheet.art) : await newArtwork(record.sheet.art,actor.prototypeToken)
    }
    const current=await directory(),ops=[]
    // Build the hierarchy parent-first. Keep the logical parent across Foundry's native depth limit.
    const pending=new Map(folders),locations=new Map()
    while(pending.size){
      let progress=false
      for(const [id,row] of pending){
        const {f,index,existing,box,nativeId}=row
        const parent=locations.get(f.folderId)
        if(f.folderId && !parent)continue
        const now=current.folders.get(id)?.doc
        if(now?.id!==existing?.doc.id || snapshot(now)!==row.original)stale()
        if(!now && globalThis.game.folders.has(nativeId))stale()
        const overflow=parent && parent.depth>=globalThis.CONST.FOLDER_MAX_DEPTH
        const folder=overflow?null:parent?.id??null
        const data={name:f.name,folder,sort:f.order,sorting:'m',type:'Actor',
          flags:{mutts:{library:{id,tab:f.tab,index,fileName,overflowParent:overflow?f.folderId:null}}}}
        if(!now)ops.push({action:'create',documentName:'Folder',keepId:true,data:[{...data,_id:nativeId}]})
        else if(box.checked)ops.push(documentUpdate(now,data))
        locations.set(id,{id:nativeId,depth:now&&!box.checked?now.ancestors.length+1:folder?parent.depth+1:1})
        pending.delete(id);progress=true
      }
      if(!progress)throw new Error('Invalid folder hierarchy.')
    }
    // Updating only some parents can produce a cycle even when both original trees are valid.
    const parents=new Map()
    for(const row of current.folders.values())parents.set(row.id,parentOf(row,current)?.id)
    for(const [id,row] of folders)if(!row.existing||row.box.checked)parents.set(id,row.f.folderId)
    for(const id of folders.keys())trail(id,key=>parents.get(key),()=>'')

    for(const {preview,index,found,original,nativeId,artwork} of selected){
      const {record,actor}=preview,currentMatches=matches(current,record.id)
      const now=currentMatches[0]?.doc
      if(currentMatches.length!==found.length || now?.id!==found[0] || snapshot(now)!==original)stale()
      const destination={folder:locations.get(record.placement?.folderId)?.id??null,sort:record.placement?.order??0,
        'flags.mutts.library':{fileName,index,unplaced:!record.placement}}
      if(now)ops.push(...replaceActor(now,actor,{...destination,...artwork}))
      else{
        if(globalThis.game.actors.has(nativeId))stale()
        const data={...actor,...artwork,_id:nativeId,folder:destination.folder,sort:destination.sort,
          flags:{mutts:{...artwork.flags?.mutts,library:destination['flags.mutts.library']}}}
        ops.push({action:'create',documentName:'Actor',keepId:true,data:[data]})
      }
    }
    if(ops.length)await globalThis.foundry.documents.modifyBatch(ops)
    globalThis.ui.notifications.info(ops.length?'Library import complete.':'All matches skipped.')
  })
}

export async function libraryExport() {
  requireGM()
  const world=await directory(),dialog=sheetDialog('Export Companion Library')
  const scopes=new Set([...world.actors,...world.folders.values()].map(row=>meta(row.doc).fileName).filter(Boolean))
  const scopeLabel=el('label','Select Library'),scope=el('select')
  scope.add(new Option('All World Sheets and Folders',''))
  scope.add(new Option('Choose Individually','/'))
  for(const name of scopes)scope.add(new Option(name,name))
  scope.value=scopes.values().next().value??''
  scopeLabel.append(scope);dialog.append(scopeLabel,el('p','Review the sheets and folders to include. Parent folders of selected entries are included automatically.'))
  const tabsByFolder=new Map()
  function addTab(row){
    while(row && !tabsByFolder.get(row.doc.id)?.has(row.tab)){
      const tabs=tabsByFolder.get(row.doc.id)??new Set()
      tabs.add(row.tab);tabsByFolder.set(row.doc.id,tabs)
      row=parentOf(row,world)
    }
  }
  for(const a of world.actors)addTab(world.native.get(a.doc.folder?.id+'/'+a.tab))
  for(const f of world.folders.values())if(meta(f.doc).tab===f.tab)addTab(f)
  // Empty native folders without a tab are represented in Characters.
  for(const f of world.folders.values())if(!tabsByFolder.has(f.doc.id))addTab(world.native.get(f.doc.id+'/character'))
  const folders=[...world.folders.values()].filter(f=>tabsByFolder.get(f.doc.id)?.has(f.tab))
  const folderList=section(dialog,'Folders'),sheetList=section(dialog,'Sheets')
  for(const [list,rows] of [[folderList,folders],[sheetList,world.actors]]){
    for(const r of rows){
      const folder=list===folderList?r:world.native.get(r.doc.folder?.id+'/'+r.tab)
      const parts=[tabLabel(r.tab),worldPath(folder,world)]
      if(list===sheetList)parts.push(r.doc.name)
      r.box=choice(list,parts.filter(Boolean).join(' / '),false)
    }
  }
  function selectScope(){for(const r of [...folders,...world.actors])r.box.checked=!scope.value || meta(r.doc).fileName===scope.value}
  scope.onchange=selectScope;selectScope()
  footer(dialog,'Export Library',async()=>{
    const current=await directory()
    const selected=new Map(),sheets=[]
    function include(row){
      const chain=new Set()
      while(row){
        if(chain.has(row.id))throw new Error('The selected folders contain a cycle.')
        if(selected.has(row.id))return
        chain.add(row.id);selected.set(row.id,row)
        row=parentOf(row,current)
      }
    }
    for(const f of folders.filter(r=>r.box.checked)){
      const now=current.folders.get(f.id)
      if(now?.doc.id!==f.doc.id)stale()
      include(now)
    }
    for(const a of world.actors.filter(r=>r.box.checked).sort((a,b)=>ordinal(a)-ordinal(b))){
      if(!globalThis.game.actors.has(a.doc.id))stale()
      let record
      try {record=actorRecord(a.doc)} catch(error){throw new Error(a.doc.name+': '+error.message,{cause:error})}
      const folder=current.native.get(a.doc.folder?.id+'/'+a.tab)
      include(folder)
      if(!meta(a.doc).unplaced || folder || order(a.doc))record.placement={folderId:folder?.id??null,order:order(a.doc)}
      else delete record.placement
      sheets.push(record)
    }
    const folderRecords=[...selected.values()].sort((a,b)=>ordinal(a)-ordinal(b)).map(f=>({
      id:f.id,name:f.doc.name,tab:f.tab,folderId:parentOf(f,current)?.id??null,order:order(f.doc)
    }))
    const backup=createBackup(sheets,undefined,folderRecords)
    parseBackup(JSON.stringify(backup))
    downloadBackup(backup,scope.selectedIndex<2?'MUTTS Library':scope.value.replace(/\.json$/i,''))
  })
}
