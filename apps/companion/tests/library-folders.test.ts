import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBackup, parseBackup } from '@mutts/core/domain/backup'
import type { Character } from '@mutts/core/domain/character'
import { childrenOf, libraryNodes, moveNode, removeFolder } from '../src/domain/library-folders.ts'
import type { LibraryFolder } from '../src/domain/library-folders.ts'
import { emptySheet } from '@mutts/core/domain/sheet'

const root = 'e25dd0de-93bc-4115-9d3d-44ef36c0f76d'
const nested = '90d44927-00a4-4bd8-af43-17aa86092d28'
const folder = (id: string, folderId: string | null): LibraryFolder => ({ id, folderId, name: id, tab: 'character', order: 0 })
const folders = [folder(root, null), folder(nested, root)]
const sheet: Character = {
  id: 'a20fbe9f-0195-4a2f-bc1e-750e7a4dc960', name: 'Sheet', revision: 1,
  createdAt: '2026-01-01T12:00:00.000Z', updatedAt: '2026-01-01T12:00:00.000Z', sheet: emptySheet(),
  placement: { folderId: nested, order: 1 },
}

test('folder moves preserve children and reject cycles or positioning beside descendants', () => {
  const nodes = libraryNodes(folders, [sheet], 'character')
  assert.deepEqual(moveNode(nodes, root, nested, 'inside'), nodes)
  assert.deepEqual(moveNode(nodes, root, sheet.id, 'before'), nodes)
  const promoted = removeFolder(nodes, nodes[0], true)
  assert.deepEqual(childrenOf(promoted, null).map(({ id }) => id), [nested])
  assert.deepEqual(childrenOf(promoted, nested).map(({ id }) => id), [sheet.id])
  assert.deepEqual(removeFolder(nodes, nodes[0], false), [])
})

test('library backups preserve empty folders and reject cycles and cross-tab references', () => {
  const library = createBackup([sheet], [], folders)
  const parsed = parseBackup(JSON.stringify(library))
  assert.deepEqual(parsed.folders, folders)
  assert.deepEqual(parsed.characters[0].placement, sheet.placement)
  assert.equal(parseBackup(JSON.stringify(createBackup([sheet]))).characters[0].placement, undefined)
  assert.throws(() => parseBackup(JSON.stringify({ ...library, folders: [folder(root, nested), folder(nested, root)] })), /cycle/)
  assert.throws(() => parseBackup(JSON.stringify({ ...library, folders: [{ ...folders[1], folderId: null, tab: 'enemy' }] })), /another tab/)
})
