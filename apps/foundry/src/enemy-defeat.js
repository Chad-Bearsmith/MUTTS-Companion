// Enemy Rules → Defeated. The MUTTS ruling may also be made below the Damage threshold.
function defeated(actor) {
  return actor?.type === 'enemy' && actor.system.portable && JSON.parse(actor.system.portable).play.root.defeated
}

export function registerEnemyDefeat() {
  const {game, Hooks, CONFIG} = globalThis
  const pending = new Map()
  const lastState = new WeakMap()
  function reconcile(actor) {
    if (!game.user?.isActiveGM || actor?.type !== 'enemy') return
    const isDefeated = defeated(actor)
    lastState.set(actor,isDefeated)
    if (!isDefeated) return
    const previous = pending.get(actor.uuid) ?? Promise.resolve()
    const work = previous.then(async () => {
      if (!defeated(actor) || !game.user.isActiveGM) return
      const matches = game.combats.filter(c => c.started).flatMap(c =>
        c.combatants.filter(t => !t.token?.getFlag('mutts','independentItem') && t.actor?.uuid === actor.uuid))
      if (!matches.length) return
      const combats=new Map()
      for(const member of matches){
        const ids=combats.get(member.parent)??[]
        ids.push(member.id);combats.set(member.parent,ids)
      }
      const revision=actor.getFlag('mutts','cleanupRevision')??'initial'
      const prior=actor.getFlag('mutts','recoveryLock')
      const previousCombats=prior?.revision===revision?(prior.combats??[prior.combat]):[]
      const combatIds=[...new Set([...previousCombats.filter(id=>game.combats.get(id)?.started),...[...combats.keys()].map(c=>c.id)])]
      await actor.setFlag('mutts','recoveryLock',{revision,combat:combatIds[0],combats:combatIds,recipient:actor.uuid})

      const status = CONFIG.specialStatusEffects.DEFEATED
      await actor.toggleStatusEffect(status,{active:true, overlay:true})
      const effect = actor.effects.find(e => e.statuses.size === 1 && e.statuses.has(status))
      if (effect && (effect.disabled || !effect.getFlag('core','overlay'))) await effect.update({disabled:false,'flags.core.overlay':true})
      for(const [combat,ids] of combats){
        if(!defeated(actor)||!game.user.isActiveGM)return
        const remaining=ids.filter(id=>combat.combatants.has(id))
        if(remaining.length)await combat.deleteEmbeddedDocuments('Combatant',remaining)
      }
    }).catch(error => globalThis.ui.notifications.error(error.message))
    pending.set(actor.uuid,work)
    work.finally(() => { if (pending.get(actor.uuid) === work) pending.delete(actor.uuid) })
  }
  function roster(combat) {
    if (combat.started) for (const c of combat.combatants) if (!c.token?.getFlag('mutts','independentItem')) reconcile(c.actor)
  }
  function scan() { if (game.user?.isActiveGM) for (const c of game.combats) roster(c) }
  Hooks.once('ready',scan)
  Hooks.on('userConnected',scan)
  Hooks.on('createCombatant',c => { if (!c.token?.getFlag('mutts','independentItem')) reconcile(c.actor) })
  Hooks.on('updateCombat',(c,change) => { if (change.round === 1) roster(c) })
  Hooks.on('updateActor',(actor,change) => { if (change.system?.portable && actor.type === 'enemy' && defeated(actor) !== lastState.get(actor)) reconcile(actor) })
}
