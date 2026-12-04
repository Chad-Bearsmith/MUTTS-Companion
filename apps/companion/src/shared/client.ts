import type { Command, View } from './model'

const endpoint = import.meta.env.VITE_COMBAT_API ?? 'https://mutts-combat.neckbearmc.workers.dev'
export const sharedPath = '#/library/combat/shared/'
const remembered = 'mutts.shared-combat.room'
export function recentRoom() { return localStorage.getItem(remembered) ?? '' }
export function rememberRoom(id: string) { localStorage.setItem(remembered, id) }
export function forgetRoom(id: string) { if (recentRoom() === id) localStorage.removeItem(remembered) }
function token() {
  const key = 'mutts.shared-combat.seat'
  let value = localStorage.getItem(key)
  if (!value) { value = crypto.randomUUID(); localStorage.setItem(key, value) }
  return value
}
export class EncounterEnded extends Error {}
async function request<T>(path: string, post: boolean, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {Authorization: 'Bearer ' + token()}
  if (body) headers['Content-Type'] = 'application/json'
  let response: Response
  try {
    response = await fetch(endpoint + '/rooms' + path, {method: post ? 'POST' : 'GET', headers,
      cache: 'no-store', body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000)})
  } catch { throw new Error('Could not reach the shared encounter. Check your connection and try again.') }
  if (response.status === 204) return null as T
  const data = await response.json()
  if (response.status === 404) throw new EncounterEnded(data.message)
  if (!response.ok) throw new Error(data.message || 'Could not open the encounter.')
  return data
}
export async function createRoom() {
  const {id} = await request<{id: string}>('', true)
  rememberRoom(id)
  return id
}
export function readRoom(id: string, revision: number) {
  return request<View | null>('/' + id + '?since=' + revision, false)
}
export function sendCommand(id: string, revision: number, command: Command) {
  return request<View | {ended: true}>('/' + id, true, {revision, command})
}
