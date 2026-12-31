import {unresolved} from './skill-controls.js'
import {openCardPrompt} from './card-prompt.js'
import {rollExpired} from './roll-status.js'
import {dueNow} from './turn-boundary.js'
import { isSharedSkill } from '@mutts/core/library/shared-skills'
// Skill Tags → Deployment. Players decide whether the Skill and its target are appropriate.
import {hasRule} from './declarations.js'
import {spentSkill} from './spent-skill.js'
import {readItem} from './exchange.ts'
import {placementOf} from './activation.js'
import {assignee,resetDeploymentPools} from './turns.js'
import {alphabetical} from './skill-tags.js'
import {stableId} from './card-receipt.js'
import {canUseDeployment} from './payment.js'
import {currentScope} from './play.js'
import {entryCard} from './sheet-model.js'
import {rollDialog} from './roll.js'
import {button, confirmPrompt, el, sheetDialog} from './controls.js'
import {phaseAt} from './combat-phases.js'

const panels = new Map()
const opening = new Map()
const advancing = new WeakMap()
const reviewQuery = 'mutts.reviewDeployment'
const state = combat => combat.getFlag('mutts','deploymentReview')
const inDeployment = combat => combat.started && phaseAt(combat,combat.round).mode === 'deployment'
const eligible=skill=>skill.function==='Action' && hasRule(skill,'unique.deployment')

async function remaining(combat) {
  const entries = new Map()
  const {game} = globalThis
  function add(c,roller,getEntry,markOwner=roller) {
    const actor = roller.actor ?? roller
    const owner = assignee(actor)
    if (!owner || (!game.user.isGM && owner.id !== game.user.id) || actor.getFlag('mutts','deploymentPassed')?.[combat.id]) return
    const entry = getEntry()
    if (!entry || !eligible(entry) || (hasRule(entry,'reward.uses') && spentSkill(entry,currentScope(roller).state))) return
    const key = [combat.id,roller.uuid,entry.id].join('/')
    if (!entries.has(key)) entries.set(key,{c,roller,actor,owner,getEntry,markOwner,key,name:entry.name})
  }
  function liveSkill(actor,id) {
    const source=actor.items.get(id)
    return source && readItem(source).entry
  }
  function subordinate(c,item) {
    if(placementOf(c)?.children[readItem(item).entry.id]==null)return
    for(const source of item.actor.items){
      if(source.type!=='skill' || !source.system.portable)continue
      const shared=readItem(source).entry
      if(shared.function==='Action' && isSharedSkill(shared))
        add(c,item,()=>{
          const live=liveSkill(item.actor,source.id)
          return live && isSharedSkill(live) ? live : undefined
        },item.actor)
    }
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
      else if(!hasRule(entry,'unique.shared-only'))add(c,c.actor,()=>{
        const live=liveSkill(c.actor,item.id)
        return hasRule(live,'unique.shared-only') ? undefined : live
      })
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
    return entryCard(entry,entry.id,{sheet:record.sheet,state:row.markOwner===row.roller?state:{...state,improvement:record.play.root.improvement},editable:true}).inspect(...args)
  },false,row.markOwner,undefined,row.roller,undefined,{combat,claim:row.claim,validate})
}

function skillCount(skills) {
  return skills.length+' Skill'+(skills.length===1?'':'s')
}
function groupedSkills(rows) {
  const groups=new Map()
  for(const row of rows){
    if(!groups.has(row.actor))groups.set(row.actor,[])
    groups.get(row.actor).push(row)
  }
  return groups
}
function pendingFreeUses(combat){
  return unresolved(Array.from(globalThis.game.messages??[]).flatMap(message=>{
    const roll=message.flags?.mutts?.rollCard
    if(roll?.deploymentCombat!==combat.id||!message.isContentVisible||rollExpired(roll))return []
    if(roll.delay&&!roll.delay.released&&!dueNow(roll.delay,combat,combat.combatant,'end'))return []
    return [{message,roll}]
  }))
}
export function activeReview(combat){
  const active=globalThis.game?.combats?.active
  return combat.active!==false && (!active || active.id===combat.id) &&
    (!combat.scene || !globalThis.canvas?.scene || combat.scene.id===globalThis.canvas.scene.id)
}
async function refresh(combat,force=false) {
  const old = panels.get(combat.id)
  if (!activeReview(combat) || !inDeployment(combat) || state(combat)!=='open') {
    old?.close()
    return
  }
  if(globalThis.game.user.isActiveGM && await resumePlacement(combat,currentStep(combat)))return
  const rows = await remaining(combat)
  if (!activeReview(combat) || !inDeployment(combat) || state(combat)!=='open') return
  const {user} = globalThis.game
  const pending=pendingFreeUses(combat)
  const own = rows.filter(r => r.owner.id === user.id)
  if (!user.isGM && !own.length&&!pending.length) { panels.get(combat.id)?.close(); return }
  if (!rows.length && !pending.length && user.isActiveGM){
    if(!advancing.has(combat))await combat.nextRound({finishDeployment:true})
    return
  }
  let panel = panels.get(combat.id)
  if (!panel && !force) return
  if (!panel) {
    panel = sheetDialog('End of Deployment','Round '+combat.round+' · Deployment')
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
  list.className='mutts-deployment-list turn-review pr-found pr-stack'
  list.replaceChildren(el('strong',(pending.length+rows.length)+' Pending'),el('p','Each Skill can be used once for 0 AP. Target yourself or an ally.'))
  for(const [actor,skills] of groupedSkills(rows)){
    const group=el('div')
    group.className='pr-box'
    group.append(el('strong',actor.name+' · '+skillCount(skills)))
    for(const row of skills){
      const line=el('div'),actions=el('div')
      line.className='pr-pair';actions.className='pr-controls'
      const mine=row.owner.id===user.id
      actions.append(button(mine?'Pass':'Review',async()=>{
        if(!mine&&!await confirmPrompt('Pass for '+actor.name+'?',row.name,
          'This ends the opportunity to use this Skill for 0 AP this round.','Pass for '+actor.name))return
        if(!inDeployment(combat)||state(combat)!=='open'||assignee(actor)?.id!==row.owner.id||
          !(await remaining(combat)).some(r=>r.claim===row.claim))return refresh(combat)
        await actor.setFlag('mutts','deploymentUses.'+row.claim,'passed')
      }))
      if(mine){
        const roll=button('Roll',()=>openRoll(combat,row))
        roll.className='primary';actions.append(roll)
      }
      line.append(el('b',row.roller===actor?row.name:row.roller.name+' · '+row.name),actions)
      group.append(line)
    }
    list.append(group)
  }
  for(const {message,roll} of pending){
    const line=el('div');line.className='pr-pair pr-box'
    line.append(el('strong',roll.name),button('Resolve',()=>openCardPrompt(message)))
    list.append(line)
  }
  const footer=el('div');footer.className='pr-footer pr-controls'
  footer.append(button('Close',()=>panel.close()))
  list.append(el('small','Finish or pass each use before the next round.'),footer)
}

function sameTurn(combat,step) {
  return inDeployment(combat) && combat.round===step.round && combat.turn===step.turn && combat.combatant?.id===step.combatant
}

function currentStep(combat) {
  return {combat:combat.id,round:combat.round,turn:combat.turn,combatant:combat.combatant?.id}
}

// A new combatant can sort before the current Initiative slot. The GM
// returns the tracker to the missed placement before reviewing free uses.
function missingPlacement(combat){
  return combat.turns.find(c=>c.actor?.system?.portable && c.actor.type!=='environment' &&
    !(combat.settings?.skipDefeated && c.isDefeated) && !c.token?.flags?.mutts?.independentItem && !placementOf(c))
}
async function resumePlacement(combat,step){
  const member=missingPlacement(combat)
  if(!member)return false
  await resetDeploymentPools([member.actor])
  if(!sameTurn(combat,step) || missingPlacement(combat)!==member)return true
  const turn=combat.turns.indexOf(member)
  if(turn>=0)await combat.update({turn,'flags.mutts.deploymentReady':member.id,'flags.mutts.resumedPlacement':member.id,
    ...(state(combat)==='open' && {'flags.mutts.deploymentReview':null})})
  return true
}

// Only a GM can see all outstanding uses, including those belonging to hidden combatants.
async function reviewAsGM(combat,step) {
  if (!opening.has(combat.id)) opening.set(combat.id,(async () => {
    if(await resumePlacement(combat,step))return 'placement'
    if (state(combat)!=='open') {
      const rows=await remaining(combat)
      if (!sameTurn(combat,step) || state(combat)==='complete') return 'stale'
      if(await resumePlacement(combat,step))return 'placement'
      if (!rows.length&&!pendingFreeUses(combat).length) return 'clear'
      await combat.setFlag('mutts','deploymentReview','open')
    }
    await refresh(combat,true)
    return 'open'
  })().finally(() => opening.delete(combat.id)))
  return opening.get(combat.id)
}

// Only the GM marks a missed placement. Returning from it must still
// run the GM check for other placements, hidden Skills and pending uses.
export function resumedPlacement(combat) {
  return inDeployment(combat) && !!combat.combatant &&
    combat.getFlag('mutts','resumedPlacement')===combat.combatant.id && !!placementOf(combat.combatant)
}

function finalOwnedTurn(combat,user) {
  return combat.combatant?.actor?.testUserPermission(user,'OWNER') &&
    (resumedPlacement(combat) || combat.turns.slice(combat.turn+1).every(c=>combat.settings.skipDefeated && c.isDefeated))
}

async function handleReviewRequest(step,{user}) {
  const {game}=globalThis
  const combat=game.combats.get(step?.combat)
  if (!game.user.isActiveGM || !user?.active || !combat || !sameTurn(combat,step) ||
      !finalOwnedTurn(combat,user) || state(combat)==='complete') return 'stale'
  return reviewAsGM(combat,step)
}

async function requestPlayerReview(combat,step) {
  const {game,ui}=globalThis
  if (!finalOwnedTurn(combat,game.user)) return false
  const gm=game.users.activeGM
  if (!gm) {
    ui.notifications.warn('An active GM is needed to review the end of Deployment.')
    return false
  }
  let result
  try { result=await gm.query(reviewQuery,step) }
  catch {
    ui.notifications.warn('The Deployment review request did not finish. Try ending your turn again.')
    return false
  }
  if (result==='open') {
    ui.notifications.info('End of Deployment is awaiting GM review.')
    if (sameTurn(combat,step)) await refresh(combat,true)
  }
  return result==='clear' && state(combat)!=='open' && gm.id===game.users.activeGM?.id && finalOwnedTurn(combat,game.user)
}

export function advanceDeploymentRound(combat,finish,advance) {
  if (!inDeployment(combat) || state(combat)==='complete') return advance()
  if (advancing.has(combat)) return advancing.get(combat)
  const step=currentStep(combat)
  const pending=(async () => {
    if (globalThis.game.user.isGM) {
      if(finish && await resumePlacement(combat,step))return combat
      if(finish&&(pendingFreeUses(combat).length||(await remaining(combat)).length))return combat
      const confirmed=finish && state(combat)==='open'
      if (!confirmed && await reviewAsGM(combat,step)!=='clear') return combat
    } else if (!await requestPlayerReview(combat,step)) return combat
    // Foundry checks the native round/turn update on the initiating client.
    if(globalThis.game.user.isGM && missingPlacement(combat))return combat
    return sameTurn(combat,step) ? advance() : combat
  })().finally(()=>advancing.delete(combat))
  advancing.set(combat,pending)
  return pending
}

export function registerDeployment() {
  const {Hooks,game,CONFIG} = globalThis
  CONFIG.queries[reviewQuery]=handleReviewRequest
  Hooks.on('combatRound',(combat,data) => {
    if (game.user.isGM && inDeployment(combat) && data.round>combat.round) data['flags.mutts.deploymentReview']='complete'
  })
  Hooks.on('combatTurnChange',async(combat,previous,next)=>{
    if (game.user.isActiveGM && combat.started && previous?.round>0 && next?.round>previous.round &&
        phaseAt(combat,previous.round).mode==='deployment' && state(combat)!=='complete') {
      await combat.setFlag('mutts','deploymentReview','complete')
    }
  })
  Hooks.on('updateCombat',(combat,change) => refresh(combat,change.active===true||change.flags?.mutts?.deploymentReview==='open'))
  Hooks.on('deleteCombat',combat => panels.get(combat.id)?.close())
  const sync = (force=false) => {
    for (const combat of game.combats) if (state(combat)==='open') void refresh(combat,force)
  }
  Hooks.once('ready',() => sync(true))
  Hooks.on('canvasReady',()=>sync(true))
  Hooks.on('userConnected',() => sync(true))
  for (const event of ['createChatMessage','updateChatMessage','deleteChatMessage','updateActor','updateItem','deleteItem','createItem','createCombatant','deleteCombatant']) Hooks.on(event,() => sync())
  Hooks.on('renderCombatTracker',(tracker,element) => {
    const combat = tracker.viewed
    if (combat && activeReview(combat) && inDeployment(combat) && state(combat)==='open') {
      const header=element.querySelector('.combat-tracker-header')
      header?.append(button('Review Deployment',() => refresh(combat,true)))
    }
  })
}
