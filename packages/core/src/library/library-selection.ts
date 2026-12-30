import { parseBackupData, type BackupEntry } from '../domain/backup.ts'
import type { LibraryFolder } from '../domain/library-folders.ts'
import { isEnemy } from '../domain/sheet-type.ts'
import { importItems, isSkillEntry, itemSummary, parseItems, remapLibraryBindings, type BuildEntry } from './item-exchange.ts'

export interface LibraryRow extends Choice {
  tab: string
  folderId: string | null
  order: number
}

export interface Choice {
  id: string
  name: string
  children?: Choice[]
  actor?: boolean
  folder?: boolean
  file?: string
  entry?: BuildEntry
  originalSkillId?: string
  description?: string
  points?: string
  build?: string[]
  blocked?: boolean
  match?: { name: string; copyOnly?: boolean }
  needsReview?: boolean
  updateFolder?: boolean
  warnings?: string[]
}

export const categories = {character:'Characters', enemy:'Enemies', skills:'Skills', flaws:'Flaws', environment:'Environmental Zones'}

export function libraryChoices(rows: LibraryRow[]): Choice[] {
  const roots = new Map(Object.entries(categories).map(([id,name]) => [id, {id,name,children:[] as Choice[]}]))
  const folders = new Map<string, Choice>()
  for (const row of rows) if (row.folder) folders.set(row.id,{...row,children:[]})
  for (const row of [...rows].sort((a,b)=>a.order-b.order || a.name.localeCompare(b.name))) {
    const {id,folderId,tab,folder} = row
    const parent = folderId ? folders.get(folderId) : roots.get(tab)
    if (!parent?.children) throw new Error('A library folder or sheet type is missing.')
    parent.children.push(folder ? folders.get(id)! : row)
  }
  const tree = [...roots.values()].filter(root=>root.children.length)
  if (allChoices(tree).filter(n=>n.folder).length !== folders.size) throw new Error('Check the library for a folder cycle.')
  return tree
}

export function allChoices(nodes: Choice[]): Choice[] {
  return nodes.flatMap(n=>[n,...allChoices(n.children ?? [])])
}

// Empty folders are selectable leaves. Nonempty folders follow their selected descendants.
export function selectionLeaves(nodes: Choice[]): Choice[] {
  return nodes.flatMap(n=>{
    if (!n.children || (n.folder && !n.children.length)) return [n]
    return selectionLeaves(n.children)
  })
}

export function includeParents(nodes: Choice[], selection: ReadonlySet<string>) {
  const result = new Set(selection)
  function visit(node: Choice) {
    node.children?.forEach(visit)
    if (node.folder && node.children?.some(child=>result.has(child.id))) result.add(node.id)
  }
  nodes.forEach(visit)
  return result
}

export type MatchAction = 'Skip' | 'Copy' | 'Replace'

export interface ImportDecisions {
  copies: Map<string,string>
  replacements: Set<string>
}

export function copyNames(leaves: Choice[], saved: string[]) {
  const reserved = new Set([...saved,...leaves.map(n=>n.name)].map(name=>name.trim().toLocaleLowerCase()))
  const names = new Map<string,string>()
  for (const n of leaves) {
    if (!n.match) continue
    let i = 1
    let name = n.name+' (Copy)'
    while (reserved.has(name.toLocaleLowerCase())) name = n.name+' (Copy '+(++i)+')'
    reserved.add(name.toLocaleLowerCase())
    names.set(n.id,name)
  }
  return names
}

// Decide on leaves first. Skipped matches must not create or update their parent folders.
export function planSelection(nodes: Choice[], selection: ReadonlySet<string>, policy: MatchAction,
  overrides: ReadonlyMap<string,MatchAction>, names: ReadonlyMap<string,string>) {
  const copies = new Map<string,string>(), replacements = new Set<string>(), skipped = new Set<string>()
  const effective = new Set<string>()
  function action(n: Choice) {
    const requested = overrides.get(n.id) ?? policy
    return n.match?.copyOnly && requested==='Replace' ? 'Skip' : requested
  }
  for (const n of selectionLeaves(nodes)) {
    if (n.blocked || !selection.has(n.id)) continue
    if (n.match) {
      const decision = action(n)
      if (decision==='Skip') {
        skipped.add(n.id)
        continue
      }
      if (decision==='Copy') copies.set(n.id,names.get(n.id) ?? '')
      else replacements.add(n.id)
    }
    effective.add(n.id)
  }
  return {action, copies, replacements, skipped, ids:includeParents(nodes,effective)}
}

// A container name makes its contents selectable. Only direct matches open their
// ancestors, so searching a sheet name leaves its Skills and Flaws collapsed.
export function searchChoices(nodes: Choice[], query: string) {
  const term = query.trim().toLocaleLowerCase()
  const expanded = new Set<string>()
  function search(rows: Choice[]): Choice[] {
    return rows.flatMap(node=>{
      const direct = [node.name,node.description,node.points,...node.build ?? []].join(' ').toLocaleLowerCase().includes(term)
      const children = node.children ? search(node.children) : []
      if (children.length || (direct && node.actor)) expanded.add(node.id)
      if (direct) return [node]
      return children.length ? [{...node,children}] : []
    })
  }
  return {visible:term ? search(nodes) : nodes,expanded}
}

export function matchingChoices(nodes: Choice[], query: string) {
  return searchChoices(nodes,query).visible
}

// Only keep folders on the path to a usable build. Empty folders belong in
// library exchange, where the folder itself can be selected for restoration.
function buildTree(rows: LibraryRow[], folders: LibraryFolder[]) {
  const byId = new Map(folders.map(folder=>[folder.id,folder]))
  const used = new Set<string>()
  for (const row of rows) {
    let id = row.folderId
    while (id && !used.has(id)) {
      const folder = byId.get(id)
      if (!folder) throw new Error('A library folder is missing.')
      used.add(id)
      id = folder.folderId
    }
  }
  return libraryChoices([...folders.filter(f=>used.has(f.id)).map(f=>({...f,folder:true})),...rows])
}

function savedRows(saved: BackupEntry[], subordinate: boolean, nextId?:()=>string): LibraryRow[] {
  if (!saved.length) return []
  // Rekey as one batch to preserve attachments, then restore the source ordering.
  const {skills,flaws} = importItems(saved.map(r=>r.entry),nextId)
  let skill=0, flaw=0
  return saved.map(({entry,placement})=>{
    const isSkill = isSkillEntry(entry)
    return {...entryChoice(isSkill ? skills[skill++] : flaws[flaw++],subordinate),
      ...(isSkill && nextId && {originalSkillId:entry.id}),
      tab:isSkill?'skills':'flaws', order:placement?.order ?? Number.MAX_SAFE_INTEGER,
      folderId:placement?.folderId ?? null}
  })
}

export function savedChoices(saved: BackupEntry[], folders: LibraryFolder[], subordinate: boolean) {
  return buildTree(savedRows(saved,subordinate),folders)
}

// A portable entry ID is unique within its own build, not across copies of an Actor.
export function buildChoices(source: string, subordinate: boolean, nextId: ()=>string) {
  let data: unknown
  try { data = JSON.parse(source) } catch { throw new Error('Choose a valid MUTTS JSON file.') }
  if (!data || typeof data !== 'object' || !('format' in data) || data.format !== 'mutts-companion-backup') {
    const entries=parseItems(source)
    return {nodes:looseChoices(entries,subordinate),preselect:entries.length===1}
  }
  const backup = parseBackupData(data)
  const saved = backup.savedEntries ?? []
  const rows = savedRows(saved,subordinate,nextId)
  for (const {id,name,sheet,placement} of backup.characters) {
    if (!sheet.skills.length && !sheet.flaws.length) continue
    const {skills,flaws} = importItems([...sheet.skills,...sheet.flaws],nextId)
    const children=looseChoices([...skills,...flaws],subordinate)
    const original=new Map(skills.map((s,i)=>[s.id,sheet.skills[i].id]))
    for(const leaf of selectionLeaves(children))if(original.has(leaf.id))leaf.originalSkillId=original.get(leaf.id)
    rows.push({id,name,actor:true,tab:isEnemy(sheet.sheetType)?'enemy':'character',
      order:placement?.order ?? Number.MAX_SAFE_INTEGER,folderId:placement?.folderId ?? null,
      children:children.map(group=>({...group,id:id+'/'+group.id}))})
  }
  if (!rows.length) throw new Error('This file has no Skills or Flaws.')
  const preselect = !backup.folders?.length && backup.characters.length+saved.length+(backup.environmentalZones?.length ?? 0)===1
  return {nodes:buildTree(rows,backup.folders ?? []),preselect}
}

// A backup can contain several sheets with the same portable IDs. Keep
// selected entries in their separate picker scopes until copyEntries runs.
// Unselected Skills must still be addressable by their original ID.
export function buildSelection(leaves: readonly Choice[], ids: ReadonlySet<string>, existing: readonly BuildEntry[]) {
  const destination = existing.filter(isSkillEntry)
  const names = new Map(destination.map(s => [s.id,s.name]))
  const external = new Map<string, {id:string; name:string}>()
  for (const row of leaves) {
    if (!row.originalSkillId || ids.has(row.id)) continue
    const id = row.originalSkillId
    external.set(row.id, {id, name:names.get(id) ?? row.name})
  }
  const selected = new Map<string,BuildEntry>()
  for (const row of leaves) {
    if (!row.entry || !ids.has(row.id)) continue
    const entry: BuildEntry = external.size ? JSON.parse(JSON.stringify(row.entry)) : row.entry
    if (external.size) remapLibraryBindings(entry, external)
    selected.set(row.id, entry)
  }
  const entries = [...selected.values()]
  const incoming = entries.filter(isSkillEntry)
  const copied = new Set(incoming.map(s => s.id))
  // Item files may be imported back onto their source sheet. The preview
  // must resolve a selected ID to the incoming Skill alone, while still
  // checking name-only references against both. Never persist preview IDs.
  const available = destination.map(s => copied.has(s.id) ? {...s,id:'existing/'+s.id} : s)
  available.push(...incoming)
  return {selected,entries,available}
}

// Presentation only. Keep the selection and copy plans in source order.
const displayNames = new Intl.Collator(undefined,{sensitivity:'base',numeric:true})
export function displayEntries<T extends {name:string}>(entries:readonly T[]) {
  return [...entries].sort((a,b)=>Number(!a.name.trim())-Number(!b.name.trim()) ||
    displayNames.compare(a.name.trim(),b.name.trim()))
}

export function displayBuild(build: {skills:BuildEntry[]; flaws:BuildEntry[]}) {
  return [...displayEntries(build.skills),...displayEntries(build.flaws)]
}

export function displayChoices(nodes:Choice[], category=''): Choice[] {
  // Keep each folder at its original position, including mixed folder/item lists.
  const sortable=(n:Choice)=>!n.folder && !n.children &&
    (!!n.entry || category==='skills' || category==='flaws')
  const entries=displayEntries(nodes.filter(sortable))
  let i=0
  return nodes.map(n=>n.children
    ? {...n,children:displayChoices(n.children,!category || n.actor ? n.id : category)}
    : sortable(n) ? entries[i++] : n)
}

export function entryChoice(entry: BuildEntry, subordinate=false): Choice {
  const entity = isSkillEntry(entry) && entry.function === 'Independent' ? entry.entity : undefined
  const build = entity && displayBuild(entity).map(child=>child.name+' · '+itemSummary(child).points)
  return {id:entry.id, name:entry.name, entry, ...itemSummary(entry), build,
    blocked:subordinate && isSkillEntry(entry) && entry.function === 'Independent'}
}

export function looseChoices(entries: BuildEntry[],subordinate=false) {
  return libraryChoices(entries.map((entry,order)=>({
    ...entryChoice(entry,subordinate), order, folderId:null, tab:isSkillEntry(entry)?'skills':'flaws',
  })))
}

// Preserve spaces, accents and rank annotations in sheet names.
export function exportFilename(name: string) {
  const stem = name.trim().replace(/[<>:"/\\|?*\p{Cc}]/gu,'-').replace(/\.json$/i,'').replace(/[. ]+$/,'')
  return (stem || 'MUTTS')+'.json'
}

export function selectionName(nodes: Choice[], ids: ReadonlySet<string>, scope='') {
  const all = selectionLeaves(nodes)
  const selected = all.filter(n=>ids.has(n.id))
  if (scope && scope!=='/' && all.every(n=>ids.has(n.id)===(n.file===scope))) return scope
  if (selected.length===1) return selected[0].name
  if (selected.length===all.length) return 'MUTTS Library'
  const branch = allChoices(nodes).reverse().find(n=>{
    if (!n.children) return false
    const leaves = selectionLeaves(n.children)
    return leaves.length===selected.length && leaves.every(leaf=>ids.has(leaf.id))
  })
  return branch?.name ?? 'MUTTS Library'
}
