import { encounterParts, fromParts } from '../../apps/companion/src/shared/parts.ts'

const maxBytes = 5 * 1024 * 1024
const encoder = new TextEncoder()
function chunks(value) {
  const text = JSON.stringify(value)
  const result = []
  for (let i = 0; i < text.length;) {
    let end = Math.min(i + 100000, text.length)
    if (end < text.length && /[\uD800-\uDBFF]/u.test(text[end - 1])) end--
    result.push(text.slice(i, end))
    i = end
  }
  return result
}

// Keep credentials out of the sections used for public WebSocket updates.
export function privatePart({ gmKey, owners, numbers, instance, hostCharacters, sources, departed, waitingDelays }) {
  return {
    gmKey, owners, numbers,
    ...(instance && {instance}),
    ...(hostCharacters && {hostCharacters}),
    ...(sources && {sources}),
    ...(departed && {departed}),
    ...(waitingDelays && {waitingDelays}),
  }
}

// Stage every mutable turn review, including GM choices and grant receipts.
// Sheet and play changes replace their records, so large portraits can stay shared.
export function stageEncounter(previous) {
  return {
    ...previous, ...(previous.departed && {departed: structuredClone(previous.departed)}),
    owners: {...previous.owners}, numbers: {...previous.numbers},
    actors: previous.actors.map(a => ({
      ...a, targets: {...a.targets}, ...(a.review && {review: structuredClone(a.review)}),
    })),
  }
}

export class EncounterStorage {
  constructor(storage) {
    this.storage = storage
    this.sql = storage.sql
    this.size = 0
  }
  createTable() {
    this.sql.exec('CREATE TABLE IF NOT EXISTS sections (name TEXT, n INTEGER, body TEXT NOT NULL, touched INTEGER, PRIMARY KEY(name,n)) WITHOUT ROWID')
  }
  load() {
    const tables = this.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('sections','version')").toArray()
    if (!tables.length) return null
    if (!tables.some(t => t.name === 'sections')) this.createTable()
    const parts = new Map()
    const buffers = new Map()
    this.size = 0
    for (const {name, body} of this.sql.exec('SELECT name, body FROM sections ORDER BY name,n')) {
      this.size += encoder.encode(body).length
      buffers.set(name, (buffers.get(name) ?? '') + body)
    }
    for (const [key, text] of buffers) parts.set(key, JSON.parse(text))
    if (parts.size) return { ...fromParts(parts), ...parts.get('private') }
    if (!this.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='version'").toArray().length ||
        !this.sql.exec('SELECT rev FROM version').toArray().length) return null
    // Existing invitations, seat keys, revision numbers and the scheduled expiry survive migration.
    const room = JSON.parse(this.sql.exec('SELECT body FROM parts ORDER BY n').toArray().map(p => p.body).join(''))
    const sections = encounterParts(room)
    sections.set('private', privatePart(room))
    this.storage.transactionSync(() => {
      this.size = this.write({put:[...sections],remove:[]}, null)
      this.sql.exec('DROP TABLE parts')
      this.sql.exec('DROP TABLE version')
    })
    return room
  }
  write(change, now) {
    let size = this.size
    for (const key of change.remove) {
      const previous = this.sql.exec('SELECT sum(length(CAST(body AS BLOB))) AS bytes FROM sections WHERE name=?',key).one()
      this.sql.exec('DELETE FROM sections WHERE name=?', key)
      size -= previous.bytes ?? 0
    }
    for (const [key, value] of change.put) {
      const next = chunks(value)
      const old = this.sql.exec('SELECT body FROM sections WHERE name=? ORDER BY n',key).toArray()
      for (let i = 0; i < next.length; i++) {
        if (old[i]?.body === next[i]) continue
        this.sql.exec('INSERT INTO sections VALUES (?,?,?,?) ON CONFLICT(name,n) DO UPDATE SET body=excluded.body,touched=excluded.touched',key,i,next[i], key === 'turn' ? now : null)
        size += encoder.encode(next[i]).length - (old[i] ? encoder.encode(old[i].body).length : 0)
      }
      if (old.length > next.length) {
        this.sql.exec('DELETE FROM sections WHERE name=? AND n>=?',key,next.length)
        for (const row of old.slice(next.length)) size -= encoder.encode(row.body).length
      }
    }
    if (now !== null && size > maxBytes && size > this.size) throw new Error('Encounter storage is full. Use smaller portraits or fewer combatants.')
    return size
  }
  // Owner-only delivery survives disconnects and code reuse. These rows never
  // enter public encounter parts. Chunk large sheets just like live sections.
  enqueue(deliveries, now) {
    if (!deliveries.length) return
    this.sql.exec('CREATE TABLE IF NOT EXISTS returns_pending (instance TEXT, seat TEXT, actor TEXT, n INTEGER, body TEXT, expires INTEGER, PRIMARY KEY(instance,seat,actor,n)) WITHOUT ROWID')
    for (const {instance, seat, record} of deliveries) {
      for (const [i,body] of chunks(record).entries()) {
        this.sql.exec('INSERT INTO returns_pending VALUES(?,?,?,?,?,?)',instance,seat,record.id,i,body,now+7*86400000)
      }
    }
  }
  hasReturns() {
    return !!this.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='returns_pending'").toArray().length
  }
  pendingSheet(instance, seat, sourceId, now) {
    return this.pickup(instance, seat, null, now).some(r=>r.sourceId===sourceId)
  }
  pickup(instance, seat, ack, now) {
    if (!this.hasReturns()) return []
    if (ack) {
      this.sql.exec('DELETE FROM returns_pending WHERE instance=? AND seat=? AND actor=?',instance,seat,ack)
      return []
    }
    const results=new Map()
    for(const row of this.sql.exec('SELECT actor,body FROM returns_pending WHERE instance=? AND seat=? AND expires>? ORDER BY actor,n',instance,seat,now)){
      results.set(row.actor,(results.get(row.actor)??'')+row.body)
    }
    return Array.from(results.values(),value=>JSON.parse(value))
  }
  expire(now) {
    if(!this.hasReturns())return null
    this.sql.exec('DELETE FROM returns_pending WHERE expires<=?',now)
    return this.sql.exec('SELECT min(expires) AS due FROM returns_pending').one().due
  }
  commit(change, now, deliveries=[]) {
    this.size = this.storage.transactionSync(() => {
      if (!this.size) this.createTable()
      this.enqueue(deliveries,now)
      return this.write(change, now)
    })
  }
  lastChange() { return this.sql.exec("SELECT touched FROM sections WHERE name='turn' AND n=0").toArray()[0]?.touched }
  clear(deliveries=[], now=Date.now()) {
    this.storage.transactionSync(()=>{
      this.enqueue(deliveries,now)
      this.sql.exec('DELETE FROM sections')
    })
    this.size = 0
  }
}
