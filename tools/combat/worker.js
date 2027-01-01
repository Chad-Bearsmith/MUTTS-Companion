import { refreshOfficialRules } from '../../packages/core/src/library/official-play.ts'
import { isEnemy } from '../../packages/core/src/domain/sheet-type.ts'
import { encounterCode, codeHint } from '../../apps/companion/src/shared/encounter-code.ts'
import { DurableObject } from 'cloudflare:workers'
import { applyCommand, encounterStarted, membership, publicView } from '../../apps/companion/src/shared/model.ts'

import { differences, encounterParts } from '../../apps/companion/src/shared/parts.ts'
import { EncounterStorage, privatePart, stageEncounter } from './storage.js'

const maxBytes = 5 * 1024 * 1024
const lifetime = 7 * 24 * 60 * 60 * 1000
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const reject = (message, status = 400) => Response.json({message}, {status})

export class CombatRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.records = new EncounterStorage(ctx.storage)
    this.room = this.records.load()
    // Refresh historical official pins and pending timing on an existing room
    // before serving a seat or validating its first command after an update.
    for (const actor of this.room?.actors ?? []) refreshOfficialRules(actor)
  }
  presence(exclude) {
    if(!this.room)return
    const sockets=this.ctx.getWebSockets().filter(s=>s!==exclude)
    const seats=new Set(sockets.map(s=>s.deserializeAttachment()))
    const offline=this.room.actors.filter(a=>!seats.has(this.room.owners[a.id])).map(a=>a.id)
    for(const s of sockets)if(s.deserializeAttachment()===this.room.gmKey){
      try{s.send(JSON.stringify({offline}))}catch{/* reconnect updates presence */}
    }
  }
  fetch(request) {
    const pair = new WebSocketPair()
    const socket = pair[1]
    this.ctx.acceptWebSocket(socket)
    socket.serializeAttachment(request.headers.get('X-Seat'))
    if (this.room && (this.room.instance ?? '') === (request.headers.get('X-Instance') ?? '')) socket.send(JSON.stringify({ready:this.room.revision}))
    else socket.close(4004, 'Encounter ended')
    this.presence()
    return new Response(null, { status:101, webSocket:pair[0], headers:{'Sec-WebSocket-Protocol':'mutts-combat-v1'} })
  }
  webSocketMessage(socket) { socket.close(1008, 'Submit commands through the encounter API.') }
  webSocketClose(socket) { socket.close(1000); this.presence(socket) }
  webSocketError(socket) { socket.close(1011); this.presence(socket) }
  deliveries(room, actors, departure) {
    return actors.flatMap(actor=>{
      const sourceId=room.sources?.[actor.id]
      if(!sourceId || isEnemy(actor.sheet?.sheetType))return []
      const {id,name,revision,createdAt,updatedAt,sheet,play,sourceRevision,sourceUpdated}=actor
      return [{instance:room.instance??'',seat:room.owners[id],
        record:{...(departure && {departure}),id:crypto.randomUUID(),combatId:id,name,revision,createdAt,updatedAt,sheet,play,sourceId,sourceRevision,sourceUpdated}}]
    })
  }
  pickup(instance,key,ack,includeState=false){
    const records=this.records.pickup(instance??'',key,ack,Date.now())
    if(!includeState)return Response.json(records)
    const waiting=!!this.room?.departed?.some(row=>row.owner===key && row.history)
    return Response.json({records,waiting})
  }
  finish() {
    const room=this.room
    const departed=(room.departed??[]).filter(row=>row.history).map(row=>({instance:room.instance??'',seat:row.owner,
      record:{cleanupOnly:true,id:crypto.randomUUID(),combatId:row.id,sourceId:row.source}}))
    this.records.clear([...this.deliveries(room,room.actors),...departed])
    this.room = null
    for (const socket of this.ctx.getWebSockets()) {
      try { socket.close(4004, 'Encounter ended') } catch { /* already disconnected */ }
    }
  }
  async createRoom(key, instance, mode) {
    const room = {revision: 1, round: 1, turn: null, actors: [], instance, gmKey: key, owners: {}, numbers: {}}
    if (['Assisted','Guided','Manual'].includes(mode)) room.reactionMode = mode
    const parts = encounterParts(room)
    parts.set('private', privatePart(room))
    const now = Date.now()
    this.records.commit({put:[...parts],remove:[]}, now)
    this.room = room
    await this.ctx.storage.setAlarm(Math.min(this.records.expire(now)??Infinity,now + lifetime))
    return publicView(room, key)
  }
  async accessCode(code, key, create, mode) {
    if (this.room && this.records.lastChange() + lifetime <= Date.now()) this.finish()
    if (!this.room) {
      if (!create) return reject('No active encounter uses that code.', 404)
      const instance = crypto.randomUUID()
      return Response.json({id: code + '~' + instance, view: await this.createRoom(key, instance, mode)})
    }
    if (create && this.room.gmKey !== key) return reject('That code is already in use. Choose another.', 409)
    return Response.json({id: code + '~' + this.room.instance, view: publicView(this.room, key)})
  }
  async handle(key, method, expected, command, wantsChanges = false, instance) {
    const previous = this.room
    if (method === 'create') {
      if (previous) return reject('Encounter already exists.', 409)
      return Response.json(await this.createRoom(key))
    }
    if (!previous || previous.instance !== instance) return reject('This encounter is no longer active.', 404)
    if (method === 'GET') return expected === previous.revision ? new Response(null, {status:204}) : Response.json(publicView(previous, key))
    if (expected !== previous.revision) return reject('The encounter changed. Review the current state and try again.', 409)
    const room = stageEncounter(previous)
    let changes
    const membershipChanged = command?.type === 'add' || command?.type === 'remove'
    try {
      // A stale client may submit the pre-combat sheet before the private
      // return has reached IndexedDB. Other sheets and seats can still join.
      if (command.type === 'add' && previous.departed?.some(row => row.owner === key && row.source === command.sheet?.id)
          && this.records.pendingSheet(previous.instance ?? '', key, command.sheet.id, Date.now()))
        return reject('Save the returning Character’s combat progress before rejoining.', 409)
      applyCommand(room, key, command)
      if (command.type === 'end') {
        this.finish()
        return Response.json({ended:true})
      }
      const before = encounterParts(previous), after = encounterParts(room)
      changes = differences(before, after)
      if (!changes.put.length && !changes.remove.length) {
        return Response.json(wantsChanges ? {...changes, revision:previous.revision} : publicView(previous,key))
      }
      room.revision++
      changes.put = changes.put.filter(([k]) => k !== 'turn')
      changes.put.push(['turn', {round:room.round, turn:room.turn, revision:room.revision}])
      const privateChanged=membershipChanged || JSON.stringify(previous.departed)!==JSON.stringify(room.departed)
      const put = privateChanged ? [...changes.put, ['private', privatePart(room)]] : changes.put
      const deliveries=command.type==='remove'?this.deliveries(previous,previous.actors.filter(a=>a.id===command.id),
        encounterStarted(previous.round,!!previous.turn,previous.actors)?'active':'staging'):[]
      this.records.commit({put,remove:changes.remove}, Date.now(),deliveries)
      this.room = room
    } catch (e) { return reject(e.message || 'Invalid encounter change.') }
    if(membershipChanged)this.presence()
    const patch = seat => ({...changes, revision:room.revision,
      ...(membershipChanged && membership(room,seat))})
    // Large additions can contain several megabytes of art. Let those clients fetch one HTTP snapshot.
    const large = JSON.stringify(changes).length > 120000
    for (const socket of this.ctx.getWebSockets()) {
      try { socket.send(JSON.stringify(large ? {refresh:room.revision} : patch(socket.deserializeAttachment()))) }
      catch { try { socket.close(1011, 'Reconnect to synchronize') } catch { /* disconnected */ } }
    }
    return Response.json(wantsChanges ? patch(key) : publicView(room,key))
  }
  async alarm() {
    const now=Date.now()
    const due=this.room?(this.records.lastChange()??0)+lifetime:Infinity
    if(due<=now)this.finish()
    const next=Math.min(this.room?due:Infinity,this.records.expire(now)??Infinity)
    if(Number.isFinite(next))await this.ctx.storage.setAlarm(next)
  }
}

async function route(request, env) {
  const url = new URL(request.url)
  if (request.method === 'GET' && url.pathname === '/version')
    return Response.json({id: env.VERSION.id})
  const upgrade = request.method === 'GET' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
  const protocols = (request.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map(v => v.trim())
  const token = upgrade && protocols[0] === 'mutts-combat-v1' ? protocols[1] : request.headers.get('Authorization')?.replace(/^Bearer /, '')
  if (!uuid.test(token ?? '')) return reject('This device needs an encounter key.', 401)
  const create = url.pathname === '/rooms' && request.method === 'POST'
  const key = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))), b => b.toString(16).padStart(2, '0')).join('')
  const byCode = /^\/rooms\/by-code\/([^/]+)$/.exec(url.pathname)
  if (byCode) {
    const code = encounterCode(byCode[1])
    if (!code) return reject(codeHint)
    if (upgrade || !['GET','POST'].includes(request.method)) return reject('Unsupported request.', 405)
    return env.ROOMS.getByName('code:' + code).accessCode(code, key, request.method === 'POST', url.searchParams.get('mode'))
  }
  const id = create ? crypto.randomUUID() : url.pathname.split('/')[2]
  const [code, instance, extra] = (id ?? '').split('~')
  if (extra !== undefined || !(instance === undefined ? uuid.test(code) : encounterCode(code) === code && uuid.test(instance)) ||
      (!create && url.pathname !== '/rooms/' + id)) return reject('Unknown encounter.', 404)
  const room = env.ROOMS.getByName(instance ? 'code:' + code : id)
  if (upgrade) return room.fetch(new Request('https://encounter/socket', {headers:{Upgrade:'websocket', 'X-Seat':key, 'X-Instance':instance ?? '', 'Sec-WebSocket-Protocol':'mutts-combat-v1'}}))
  if (create) {
    const response = await room.handle(key, 'create')
    return Response.json({id, view: await response.json()}, {status: response.status})
  }
  if (url.searchParams.has('returns')) {
    const ack=url.searchParams.get('ack')
    if (request.method==='GET' && !ack)return room.pickup(instance,key,null,url.searchParams.has('state'))
    if (request.method==='POST' && uuid.test(ack??''))return room.pickup(instance,key,ack)
    return reject('Invalid return request.')
  }
  if (request.method === 'GET') return room.handle(key, 'GET', Number(url.searchParams.get('since')), undefined, false, instance)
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
  return room.handle(key, 'POST', body?.revision, body?.command, url.searchParams.get('changes') === '1', instance)
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? ''
    if (origin && origin !== 'https://chad-bearsmith.github.io' && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return reject('Unknown Companion origin.', 403)
    const response = request.method === 'OPTIONS' ? new Response(null, {status: 204}) : await route(request, env)
    if (response.status === 101) return response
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
