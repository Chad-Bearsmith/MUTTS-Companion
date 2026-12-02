// Disclosure preferences are local UI state, separate from portable Actor data.
export function effectDisclosures(worldId, userId, uuid, storage = globalThis.localStorage) {
  const key = JSON.stringify(['mutts.effectCards', worldId, userId, uuid])
  function read() {
    const values = JSON.parse(storage.getItem(key) ?? '[]')
    return new Set(Array.isArray(values) ? values : [])
  }
  const initial = read()
  return {
    isOpen: sources => sources.some(source => initial.has(source.id)),
    setOpen(sources, open) {
      const current = read()
      for (const source of sources) {
        if (open) current.add(source.id)
        else current.delete(source.id)
      }
      if (current.size) storage.setItem(key, JSON.stringify([...current]))
      else storage.removeItem(key)
    },
  }
}
