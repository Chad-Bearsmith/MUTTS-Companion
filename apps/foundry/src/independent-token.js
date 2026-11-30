import { readItem } from './exchange.ts'

export function independentLink(actor) {
  return actor?.token?.getFlag('mutts', 'independentItem')
}

export async function placeIndependent(item, board, point) {
  if (!board?.ready || !board.scene) throw new Error('Open a scene to place this Independent.')
  if (!item?.actor || !item.isOwner || readItem(item).entry.function !== 'Independent')
    throw new Error('Choose an Independent Skill you own.')
  if (!globalThis.CONFIG.Token.documentClass.canUserCreate(globalThis.game.user))
    throw new Error('Token creation requires scene token permission.')
  const owner = item.actor
  const position = board.grid.getSnappedPoint(point, { mode: globalThis.CONST.GRID_SNAPPING_MODES.TOP_LEFT_CORNER })
  const token = await owner.getTokenDocument({
    ...position, name: item.name, actorLink: false,
    texture: { src: item.img }, flags: { mutts: { independentItem: item.uuid } },
    bar1: { attribute: null }, bar2: { attribute: null }
  })
  return board.scene.createEmbeddedDocuments('Token', [token.toObject()])
}

export function registerIndependentDrops() {
  globalThis.Hooks.on('dropCanvasData', (board, data) => {
    if (data.type !== 'mutts-independent') return
    globalThis.fromUuid(data.uuid).then(item => placeIndependent(item,board,data)).catch(error => globalThis.ui.notifications.error(error.message))
    return false
  })
}

export function placeAtViewCenter(item) {
  const board = globalThis.canvas
  if (!board?.ready) throw new Error('Open a scene to place this Independent.')
  return placeIndependent(item,board,board.stage.pivot)
}
