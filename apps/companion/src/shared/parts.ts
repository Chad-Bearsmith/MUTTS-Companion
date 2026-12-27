// Storage and live updates use the same public sections. A sheet (including its portrait)
// is independent of the mutable combat state of its owner and each Independent Skill.
import type { Encounter, Participant, View } from './model'
import type { EntityPlay, PlayState } from '@mutts/core/domain/play'

export type Parts = Map<string, unknown>
export interface Changes { put: [string, unknown][]; remove: string[] }
export interface Update extends Changes { sources?:Record<string,string>; revision: number; owned?: string[]; hostCharacterIds?: string[] }

const entityLists = ['effects', 'trackers', 'improvement', 'skillUses'] as const

function storeEntity(parts: Parts, prefix: string, state: EntityPlay) {
  const values = { ...state } as Partial<EntityPlay>
  for (const key of entityLists) {
    if (values[key] !== undefined) parts.set(prefix + '/' + key, values[key])
    delete values[key]
  }
  parts.set(prefix, values)
}

function readEntity(parts: Parts, prefix: string): EntityPlay {
  const state = { ...(parts.get(prefix) as EntityPlay) }
  for (const key of entityLists) {
    const value = parts.get(prefix + '/' + key)
    if (value !== undefined) Object.assign(state, { [key]: value })
  }
  return state
}

export function encounterParts(room: Encounter): Parts {
  const parts: Parts = new Map()
  parts.set('turn', { revision: room.revision, round: room.round, turn: room.turn })
  if(room.reactionMode)parts.set('reactionMode',room.reactionMode)
  if(room.transfers)parts.set('transfers',room.transfers)
  if(room.zones)parts.set('zones',room.zones)
  parts.set('roster', room.actors.map(a => a.id))
  for (const actor of room.actors) {
    const { sheet, play, targets, ...info } = actor
    const prefix = actor.id + '/'
    parts.set(prefix + 'info', info)
    parts.set(prefix + 'targets', targets)
    if (sheet) parts.set(prefix + 'sheet', sheet)
    if (play) {
      const { root, independent, ...settings } = play
      parts.set(prefix + 'play', { ...settings, independent: independent.map(s => s.id) })
      storeEntity(parts, prefix + 'root', root)
      for (const child of independent) storeEntity(parts, prefix + child.id, child.state)
    }
  }
  return parts
}

export function fromParts(parts: Parts): Encounter {
  const actors = (parts.get('roster') as string[]).map(id => {
    const get = (key: string) => parts.get(id + '/' + key)
    const actor = { ...(get('info') as Participant), targets: get('targets') as Participant['targets'] }
    const sheet = get('sheet') as Participant['sheet']
    if (sheet) actor.sheet = sheet
    const settings = get('play') as (Omit<PlayState, 'root' | 'independent'> & { independent: string[] }) | undefined
    if (settings) actor.play = { ...settings, root: readEntity(parts, id + '/root'),
      independent: settings.independent.map(child => ({ id: child, state: readEntity(parts, id + '/' + child) })) }
    return actor
  })
  return { ...(parts.get('turn') as Omit<Encounter, 'actors'>), ...(parts.has('reactionMode')&&{reactionMode:parts.get('reactionMode') as Encounter['reactionMode']}), ...(parts.has('transfers')&&{transfers:parts.get('transfers') as Encounter['transfers']}), ...(parts.has('zones')&&{zones:parts.get('zones') as Encounter['zones']}), actors }
}

export function differences(before: Parts, after: Parts): Changes {
  const put: Changes['put'] = []
  for (const [key, value] of after) {
    const previous = before.get(key)
    if (previous !== value && JSON.stringify(previous) !== JSON.stringify(value)) put.push([key, value])
  }
  return { put, remove: [...before.keys()].filter(k => !after.has(k)) }
}

export function applyUpdate(view: View, change: Update): View {
  const parts = encounterParts(view)
  for (const key of change.remove) parts.delete(key)
  for (const [key, value] of change.put) parts.set(key, value)
  return { ...fromParts(parts), sources:change.sources??view.sources, gm: view.gm, owned: change.owned ?? view.owned,
    ...(view.gm && {hostCharacterIds: change.hostCharacterIds ?? view.hostCharacterIds}) }
}
