import { emptyPlay, type PlayState } from '@mutts/core/domain/play'

// An encounter owns its own resources and pending resolutions. Only Enemies start fresh.
export function combatPlay(source: PlayState | undefined, enemy: boolean) {
  const play = structuredClone(source ?? emptyPlay())
  play.notes = ''
  delete play.enemyDamageLocked
  for (const state of [play.root, ...play.independent.map(entry => entry.state)]) {
    delete state.compelTurn
    delete state.applications
    delete state.recoveryLocked
    if(enemy)delete state.nextMode
    // Keep paid table tasks until release. Never import a prior encounter's
    // triggers or a template Enemy's pending actions into a new encounter.
    const original = state.skillUses
    if (state.skillUses) state.skillUses = state.skillUses.filter(use => {
      if (!use.combat && !use.removal) return true
      if (enemy || !use.expertise || !use.useId || !use.roll || !use.combat?.delay ||
          use.result || use.round || use.eventRound || use.triggerId || use.removal) return false
      const turns = use.combat.delay.when.match(/^start of your turn after (\d+) turn/i)
      if (turns) use.turnsLeft = Number(turns[1])
      return true
    })
    if (original && state.flawEvents) {
      const dropped = new Set(original.filter(use => !state.skillUses?.includes(use)).map(use => use.useId))
      state.flawEvents = state.flawEvents.filter(event => !event.waitFor || !dropped.has(event.waitFor))
    }
    if (enemy) {
      state.damage = 0
      state.defeated = false
      if (state.ap !== null) state.ap = 0
    }
  }
  return play
}
