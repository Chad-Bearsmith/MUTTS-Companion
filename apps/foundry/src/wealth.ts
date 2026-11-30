interface WealthActor {
  isOwner: boolean
  type: string
  system: { portable: string }
  update(change: { 'system.portable': string }): Promise<unknown>
}

const wealthWrites = new WeakMap<WealthActor, Promise<void>>()

export function stepWealth(actor: WealthActor, delta: number) {
  const prior = wealthWrites.get(actor) ?? Promise.resolve()
  const next = prior.catch(() => {}).then(() => writeWealth(actor, delta))
  wealthWrites.set(actor, next)
  return next
}

async function writeWealth(actor: WealthActor, delta: number) {
  if (!actor.isOwner) throw new Error('Only an owner or GM can adjust Wealth.')
  if (delta !== -1 && delta !== 1) throw new Error('Choose a one-point Wealth adjustment.')
  const stored = JSON.parse(actor.system.portable)
  if (actor.type === 'enemy' && stored.play.wealth == null) throw new Error('This Enemy has no Wealth balance.')
  const balance = stored.play.wealth ?? 0
  const next = Math.max(0, balance + delta)
  if (!Number.isSafeInteger(next)) throw new Error('Wealth is out of range.')
  if (next === balance) return
  stored.play.wealth = next
  await actor.update({'system.portable':JSON.stringify(stored)})
}
