import { parseBackupData } from '../domain/backup.ts'
import { sheetTypeName } from '../domain/sheet-type.ts'
import { importItems, isSkillEntry, itemSummary, parseItems, type BuildEntry } from './item-exchange.ts'

export interface LibraryRow extends Choice {
  tab: string
  folderId: string | null
  order: number
}

export interface Choice {
  id: string
  name: string
  children?: Choice[]
  folder?: boolean
  file?: string
  entry?: BuildEntry
  description?: string
  points?: string
  build?: string[]
  blocked?: boolean
  match?: { name: string; copyOnly?: boolean }
  needsReview?: boolean
  updateFolder?: boolean
  warnings?: string[]
}

const categories = {character:'Characters', enemy:'Enemies', skills:'Skills', flaws:'Flaws', environment:'Environmental Zones'}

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
  if (allChoices(tree).length !== tree.length + rows.length) throw new Error('Check the library for a folder cycle.')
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

export function matchingChoices(nodes: Choice[], query: string): Choice[] {
  const term = query.trim().toLocaleLowerCase()
  if (!term) return nodes
  return nodes.flatMap(node=>{
    if ([node.name,node.description,node.points,...node.build ?? []].join(' ').toLocaleLowerCase().includes(term)) return [node]
    const children = matchingChoices(node.children ?? [],term)
    return children.length ? [{...node,children}] : []
  })
}

// A portable entry ID is unique within its own build, not across copies of an Actor.
// Re-key each source separately, including its attachment links, before combining choices.
export function buildChoices(source: string, subordinate: boolean, nextId: ()=>string) {
  let data: unknown
  try { data = JSON.parse(source) } catch { throw new Error('Choose a valid MUTTS JSON file.') }
  const nodes: Choice[] = []
  const library = !!data && typeof data === 'object' && 'format' in data && data.format === 'mutts-companion-backup'
  if (library) {
    const backup = parseBackupData(data)
    const saved = backup.savedEntries?.map(row=>row.entry)
    if (saved?.length) {
      const {skills,flaws} = importItems(saved,nextId)
      nodes.push(...looseChoices([...skills,...flaws],subordinate))
    }
    for (const {name,sheet} of backup.characters) {
      if (!sheet.skills.length && !sheet.flaws.length) continue
      const {skills,flaws} = importItems([...sheet.skills,...sheet.flaws],nextId)
      const id = 'source-'+nodes.length
      const groups = looseChoices([...skills,...flaws],subordinate)
      nodes.push({id,name:name+' · '+sheetTypeName(sheet.sheetType),
        children:groups.map(group=>({...group,id:id+'/'+group.id}))})
    }
  } else nodes.push(...looseChoices(parseItems(source),subordinate))
  if (!nodes.length) throw new Error('This file has no Skills or Flaws.')
  return {nodes,preselect:!library}
}

export function entryChoice(entry: BuildEntry, subordinate=false): Choice {
  const entity = isSkillEntry(entry) && entry.function === 'Independent' ? entry.entity : undefined
  const build = entity && [...entity.skills,...entity.flaws].map(child=>child.name+' · '+itemSummary(child).points)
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
