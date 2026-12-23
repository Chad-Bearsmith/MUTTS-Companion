import {entryKind, type SavedEntry} from './saved-entries.ts'
import type { Character } from '@mutts/core/domain/character'
import { sheetTypeKey } from '@mutts/core/domain/sheet-type'
import type { LibraryFolder, LibraryPlacement } from '@mutts/core/domain/library-folders'
export type { LibraryFolder, LibraryPlacement } from '@mutts/core/domain/library-folders'

export interface LibraryNode extends LibraryPlacement {
  id: string
  kind: 'folder' | 'sheet'
  name: string
}

export type DropPosition = 'before' | 'after' | 'inside'

export type LibraryRecord = Character | SavedEntry | import('../library/environment').EnvironmentalZone
export function libraryTab(record: LibraryRecord) {
  return 'entry' in record ? entryKind(record.entry) : 'coverage' in record ? 'environment' : sheetTypeKey(record.sheet?.sheetType)
}

export function libraryNodes(folders: readonly LibraryFolder[], sheets: readonly LibraryRecord[], tab: string): LibraryNode[] {
  const local = folders.filter((folder) => folder.tab === tab)
  const tabSheets = sheets.filter(record => libraryTab(record) === tab)
  const folderIds = new Set(local.map(({ id }) => id))
  return [
    ...local.map(({ id, name, folderId, order }): LibraryNode => ({ id, name, folderId, order, kind: 'folder' })),
    ...tabSheets
      .sort((a, b) => ('updatedAt' in b && 'updatedAt' in a ? b.updatedAt.localeCompare(a.updatedAt) : 0) || a.name.localeCompare(b.name))
      .map(({ id, name, placement }, index): LibraryNode => ({
        id, name, kind: 'sheet',
        folderId: placement?.folderId && folderIds.has(placement.folderId) ? placement.folderId : null,
        order: placement?.order ?? Number.MAX_SAFE_INTEGER - tabSheets.length + index,
      })),
  ]
}

export function childrenOf(nodes: readonly LibraryNode[], folderId: string | null) {
  return nodes.filter((node) => node.folderId === folderId).sort((a, b) => a.order - b.order)
}

const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export function sortLibraryNodes(nodes: readonly LibraryNode[]) {
  const siblings = new Map<string | null, LibraryNode[]>()
  for (const node of nodes) {
    const group = siblings.get(node.folderId)
    if (group) group.push(node)
    else siblings.set(node.folderId, [node])
  }
  return Array.from(siblings.values()).flatMap(group => group.sort((a, b) =>
    Number(a.kind === 'sheet') - Number(b.kind === 'sheet') ||
    byName.compare(a.name.trim(), b.name.trim()) || a.order - b.order
  ).map((node, order) => node.order === order ? node : { ...node, order }))
}

export function descendants(nodes: readonly LibraryNode[], folderId: string) {
  const result: LibraryNode[] = []
  const pending = [folderId]
  const visited = new Set(pending)
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    for (const node of childrenOf(nodes, id)) {
      if (visited.has(node.id)) continue
      result.push(node)
      visited.add(node.id)
      if (node.kind === 'folder') pending.push(node.id)
    }
  }
  return result
}

export function canMoveNode(nodes: readonly LibraryNode[], id: string, target: string | null, position: DropPosition) {
  if (target === null) return position === 'inside'
  if (target === id) return false
  const destination = nodes.find((node) => node.id === target)
  return !!destination && (position !== 'inside' || destination.kind === 'folder') &&
    !descendants(nodes, id).some((node) => node.id === target)
}

export function moveNode(nodes: readonly LibraryNode[], id: string, target: string | null, position: DropPosition): LibraryNode[] {
  if (!canMoveNode(nodes, id, target, position)) return [...nodes]
  const item = nodes.find((node) => node.id === id)
  if (!item) return [...nodes]
  const anchor = nodes.find((node) => node.id === target)
  const folderId = position === 'inside' ? target : anchor?.folderId ?? null
  const remaining = nodes.filter((node) => node.id !== id)
  const siblings = childrenOf(remaining, folderId)
  const index = siblings.findIndex((node) => node.id === target)
  siblings.splice(position === 'inside' ? siblings.length : index + Number(position === 'after'), 0, { ...item, folderId })
  return [...remaining.filter((node) => node.folderId !== folderId), ...siblings.map((node, order) => ({ ...node, order }))]
}

export function removeFolder(nodes: readonly LibraryNode[], folder: LibraryNode, keepContents: boolean) {
  if (!keepContents) {
    const removed = new Set([folder.id, ...descendants(nodes, folder.id).map(({ id }) => id)])
    return nodes.filter(({ id }) => !removed.has(id))
  }
  const siblings = childrenOf(nodes, folder.folderId).flatMap((node) => node.id === folder.id
    ? childrenOf(nodes, folder.id).map((child) => ({ ...child, folderId: folder.folderId }))
    : [node])
  return [...nodes.filter((node) => node.folderId !== folder.folderId && node.folderId !== folder.id),
    ...siblings.map((node, order) => ({ ...node, order }))]
}
