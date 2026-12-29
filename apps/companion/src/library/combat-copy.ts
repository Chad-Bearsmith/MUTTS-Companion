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
    if (state.skillUses) state.skillUses = state.skillUses.filter(use => !use.combat && !use.removal)
    if (enemy) {
      state.damage = 0
      state.defeated = false
      if (state.ap !== null) state.ap = 0
    }
  }
  return play
}
