import { emptyPlay, type PlayState } from '@mutts/core/domain/play'
import { resetDeploymentAP } from '../deployment.ts'

// SRD 53 · Order of Operations & Resolutions. Starting combat expires rolls,
// not conditions, scene counters, or costs paid for the expired rolls.
export function combatPlay(source: PlayState | undefined, enemy: boolean, staging = false) {
  const play = resetDeploymentAP(structuredClone(source ?? emptyPlay()))
  delete play.manualCombat
  play.notes = ''
  delete play.enemyDamageLocked
  for (const state of [play.root, ...play.independent.map(entry => entry.state)]) {
    delete state.compelTurn
    delete state.recoveryLocked
    if (!staging || enemy) {
      delete state.applications
      delete state.skillUses
      if (state.flawEvents) state.flawEvents = state.flawEvents.filter(event => !event.waitFor)
    }
    if (enemy) {
      delete state.nextMode
      state.damage = 0
      state.defeated = false
    }
  }
  return play
}

export function hasUnresolved(play?: PlayState) {
  return !!play && [play.root,...play.independent.map(i=>i.state)].some(state =>
    state.applications?.some(a=>a.success===undefined) || state.skillUses?.some(use=>
      !use.result || use.combat?.scheduled?.length))
}
