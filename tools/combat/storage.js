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
export function privatePart({ gmKey, owners, numbers, instance, hostCharacters, sources }) { return { ...(sources && {sources}), gmKey, owners, numbers, ...(hostCharacters && { hostCharacters }), ...(instance && { instance }) } }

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
  commit(change, now) {
    this.size = this.storage.transactionSync(() => {
      if (!this.size) this.createTable()
      return this.write(change, now)
    })
  }
  lastChange() { return this.sql.exec("SELECT touched FROM sections WHERE name='turn' AND n=0").toArray()[0]?.touched }
  clear() {
    this.sql.exec('DELETE FROM sections')
    this.size = 0
  }
}
