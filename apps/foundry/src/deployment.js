// Skill Tags → Deployment. Players decide whether the Skill and its target are appropriate.
import {findLinkedTag} from '@mutts/core/library/reference'
import {readItem, reference} from './exchange.ts'
import {assignee} from './turns.js'
import {alphabetical} from './skill-tags.js'
import {stableId} from './card-receipt.js'
import {canUseDeployment} from './payment.js'
import {currentScope} from './play.js'
import {entryCard} from './sheet-model.js'
import {rollDialog} from './roll.js'
import {button, el, sheetDialog} from './controls.js'
import {phaseAt} from './combat-phases.js'

const panels = new Map()
const opening = new Map()
const state = combat => combat.getFlag('mutts','deploymentReview')
const inDeployment = combat => combat.started && phaseAt(combat,combat.round).mode === 'deployment'
const eligible = skill => skill.function === 'Action' && skill.tags.some(t => findLinkedTag(reference,t)?.id === 'unique.deployment')

async function remaining(combat) {
  const entries = new Map()
  const {game} = globalThis
  function add(c,roller,getEntry) {
    const actor = roller.actor ?? roller
    const owner = assignee(actor)
    if (!owner || (!game.user.isGM && owner.id !== game.user.id) || actor.getFlag('mutts','deploymentPassed')?.[combat.id]) return
    const entry = getEntry()
    if (!entry || !eligible(entry)) return
    const key = [combat.id,roller.uuid,entry.id].join('/')
    if (!entries.has(key)) entries.set(key,{c,roller,actor,owner,getEntry,key,name:entry.name})
  }
  function subordinate(c,item) {
    for (const child of readItem(item).entry.entity?.skills ?? []) {
      add(c,item,() => readItem(item).entry.entity?.skills.find(s => s.id === child.id))
    }
  }
  for (const c of combat.combatants) {
    const link = c.token?.getFlag('mutts','independentItem')
    if (link) {
      const item = globalThis.fromUuidSync(link)
      if (item?.isOwner) subordinate(c,item)
      continue
    }
    if (!c.actor?.isOwner) continue
    for (const item of c.actor.items) {
      if (item.type !== 'skill' || !item.system.portable) continue
      const entry = readItem(item).entry
      if (entry.function === 'Independent') subordinate(c,item)
      else add(c,c.actor,() => c.actor.items.has(item.id) ? readItem(c.actor.items.get(item.id)).entry : undefined)
    }
  }
  const rows = await Promise.all([...entries.values()].map(async row => ({...row,claim:await stableId(row.key)})))
  return alphabetical(rows.filter(r => !r.actor.getFlag('mutts','deploymentUses')?.[r.claim]),r => r.roller.name+' '+r.name)
}

function openRoll(combat,row) {
  function validate() {
    const current=globalThis.fromUuidSync(row.roller.uuid)
    const entry=current && row.getEntry()
    if (!current?.isOwner || !combat.combatants.has(row.c.id) || !inDeployment(combat) || state(combat)!=='open' ||
      assignee(row.actor)?.id!==globalThis.game.user.id || !entry || !eligible(entry) ||
      !canUseDeployment(combat,row.actor,row.claim))
      throw new Error('This Deployment use is unavailable.')
    return row.c
  }
  validate()
  rollDialog(row.actor,row.name,(...args) => {
    validate()
    const {record,state} = currentScope(row.roller)
    const entry = row.getEntry()
    return entryCard(entry,entry.id,{sheet:record.sheet,state,editable:true}).inspect(...args)
  },false,row.roller,undefined,row.roller,undefined,{combat,claim:row.claim,validate})
}

async function refresh(combat,force=false) {
  const old = panels.get(combat.id)
  if (!inDeployment(combat) || state(combat)!=='open') {
    old?.close()
    return
  }
  const rows = await remaining(combat)
  if (!inDeployment(combat) || state(combat)!=='open') return
  const {user} = globalThis.game
  const own = rows.filter(r => r.owner.id === user.id)
  if (!user.isGM && !own.length) { panels.get(combat.id)?.close(); return }
  let panel = panels.get(combat.id)
  if (!panel && !force) return
  if (!panel) {
    panel = sheetDialog('End of Deployment',combat.scene?.name)
    panels.set(combat.id,panel)
    const section = el('section')
    section.className = 'mutts-deployment-list'
    panel.append(section)
    panel.classList.add('mutts-deployment-prompt')
    panel.addEventListener('close',() => { panels.delete(combat.id); panel.remove() },{once:true})
    document.body.append(panel)
    panel.show()
  }
  const list = panel.querySelector('section')
  list.replaceChildren(el('p','Each listed Skill may be used once for 0 AP. Choose yourself or an ally as the target.'))
  for (const row of own) list.append(button(row.roller.name+' · '+row.name,() => openRoll(combat,row)))
  if (own.length) list.append(button('Pass Remaining Skills',async () => {
    for (const actor of new Set(own.map(r => r.actor))) await actor.setFlag('mutts','deploymentPassed.'+combat.id,true)
    await refresh(combat)
  }))
  if (user.isGM) {
    const others = [...new Set(rows.filter(r => r.owner.id !== user.id).map(r => r.owner.name))]
    if (others.length) list.append(el('p','Awaiting '+others.join(', ')+'. Continuing ends the remaining free uses.'))
    if (!rows.length) list.append(el('p','Deployment review is complete.'))
    list.append(button('Continue to Next Round',async () => {
      if (state(combat)==='open' && inDeployment(combat)) await combat.nextRound({finishDeployment:true})
    }))
  }
}

export async function reviewDeployment(combat) {
  if (!globalThis.game.user.isGM || !inDeployment(combat) || state(combat)==='complete') return false
  if (!opening.has(combat.id)) opening.set(combat.id,(async () => {
    if (state(combat)!=='open') {
      if (!(await remaining(combat)).length) return false
      await combat.setFlag('mutts','deploymentReview','open')
    }
    await refresh(combat,true)
    return true
  })().finally(() => opening.delete(combat.id)))
  return opening.get(combat.id)
}

export function registerDeployment() {
  const {Hooks,game} = globalThis
  Hooks.on('combatRound',(combat,data) => {
    if (inDeployment(combat) && data.round>combat.round) data['flags.mutts.deploymentReview']='complete'
  })
  Hooks.on('updateCombat',(combat,change) => refresh(combat,change.flags?.mutts?.deploymentReview==='open'))
  Hooks.on('deleteCombat',combat => panels.get(combat.id)?.close())
  const sync = (force=false) => {
    for (const combat of game.combats) if (state(combat)==='open') void refresh(combat,force)
  }
  Hooks.once('ready',() => sync(true))
  Hooks.on('userConnected',() => sync(true))
  for (const event of ['updateActor','updateItem','deleteItem','createItem','createCombatant','deleteCombatant']) Hooks.on(event,() => sync())
  Hooks.on('renderCombatTracker',(tracker,element) => {
    const combat = tracker.viewed
    if (combat && inDeployment(combat) && state(combat)==='open') {
      const header=element.querySelector('.combat-tracker-header')
      header?.append(button('Review Deployment',() => refresh(combat,true)))
    }
  })
}
