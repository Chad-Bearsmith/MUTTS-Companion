import { DurableObject } from 'cloudflare:workers'
import { applyCommand, publicView } from '../../apps/companion/src/shared/model.ts'

const maxBytes = 5 * 1024 * 1024
const lifetime = 7 * 24 * 60 * 60 * 1000
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const reject = (message, status = 400) => Response.json({message}, {status})

export class CombatRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec('CREATE TABLE IF NOT EXISTS parts (n INTEGER PRIMARY KEY, body TEXT NOT NULL)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS version (rev INTEGER)')
  }
  save(room) {
    const data = JSON.stringify(room)
    if (new TextEncoder().encode(data).length > maxBytes) throw new Error('Encounter storage is full. Use smaller portraits or fewer combatants.')
    this.sql.exec('DELETE FROM parts')
    for (let offset = 0; offset < data.length;) {
      let end = Math.min(offset + 100000, data.length)
      if (end < data.length && /[\uD800-\uDBFF]/u.test(data[end - 1])) end--
      this.sql.exec('INSERT INTO parts VALUES (?, ?)', offset, data.slice(offset, end))
      offset = end
    }
    this.sql.exec('DELETE FROM version')
    this.sql.exec('INSERT INTO version VALUES (?)', room.revision)
  }
  async handle(key, method, expected, command) {
    const version = this.sql.exec('SELECT rev FROM version').toArray()[0]?.rev
    if (method === 'create') {
      if (version) return reject('Encounter already exists.', 409)
      const room = {revision: 1, round: 1, turn: null, actors: [], gmKey: key, owners: {}, numbers: {}}
      this.ctx.storage.transactionSync(() => this.save(room))
      await this.ctx.storage.setAlarm(Date.now() + lifetime)
      return Response.json(publicView(room, key))
    }
    if (!version) return reject('This encounter has ended or its invite link is invalid.', 404)
    if (method === 'GET' && expected === version) return new Response(null, {status: 204})
    if (method !== 'GET' && expected !== version) return reject('The encounter changed. Review the current state and try again.', 409)
    const room = JSON.parse(this.sql.exec('SELECT body FROM parts ORDER BY n').toArray().map(p => p.body).join(''))
    if (method !== 'GET') {
      try {
        applyCommand(room, key, command)
        if (command.type === 'end') {
          this.ctx.storage.transactionSync(() => {
            this.sql.exec('DELETE FROM parts')
            this.sql.exec('DELETE FROM version')
          })
          return Response.json({ended: true})
        }
        room.revision++
        this.ctx.storage.transactionSync(() => this.save(room))
      } catch (e) { return reject(e.message || 'Invalid encounter change.') }
      await this.ctx.storage.setAlarm(Date.now() + lifetime)
    }
    return Response.json(publicView(room, key))
  }
  async alarm() { await this.ctx.storage.deleteAll() }
}

async function route(request, env) {
  const url = new URL(request.url)
  const token = request.headers.get('Authorization')?.replace(/^Bearer /, '')
  if (!uuid.test(token ?? '')) return reject('This device needs an encounter key.', 401)
  const create = url.pathname === '/rooms' && request.method === 'POST'
  const id = create ? crypto.randomUUID() : url.pathname.split('/')[2]
  if (!uuid.test(id ?? '') || (!create && url.pathname !== '/rooms/' + id)) return reject('Unknown encounter.', 404)
  const key = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), b => b.toString(16).padStart(2, '0')).join('')
  const room = env.ROOMS.getByName(id)
  if (create) {
    const response = await room.handle(key, 'create')
    return Response.json({id, view: await response.json()}, {status: response.status})
  }
  if (request.method === 'GET') return room.handle(key, 'GET', Number(url.searchParams.get('since')))
  if (request.method !== 'POST') return reject('Unsupported request.', 405)
  const reader = request.body?.getReader()
  if (!reader) return reject('Missing command.')
  const decoder = new TextDecoder()
  let text = '', size = 0
  for (;;) {
    const {done, value} = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) { await reader.cancel(); return reject('Sheet is too large to share. Try a smaller portrait.', 413) }
    text += decoder.decode(value, {stream: true})
  }
  let body
  try { body = JSON.parse(text + decoder.decode()) } catch { return reject('Invalid command.') }
  return room.handle(key, 'POST', body?.revision, body?.command)
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? ''
    if (origin && origin !== 'https://chad-bearsmith.github.io' && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return reject('Unknown Companion origin.', 403)
    const response = request.method === 'OPTIONS' ? new Response(null, {status: 204}) : await route(request, env)
    const headers = new Headers(response.headers)
    headers.set('Access-Control-Allow-Origin', origin || 'https://chad-bearsmith.github.io')
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    headers.set('Access-Control-Max-Age', '600')
    headers.set('Cache-Control', 'no-store')
    headers.set('Vary', 'Origin')
    return new Response(response.body, {status: response.status, headers})
  }
}
