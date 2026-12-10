// Skill Tags → Deployment. Players decide whether the Skill and its target are appropriate.
import {hasRule} from './declarations.js'
import {spentSkill} from './spent-skill.js'
import {definitions,tagInstance} from './tag-editor.js'
import {allowsStunt,stuntIssue} from './stunting.js'
import {readItem} from './exchange.ts'
import {assignee} from './turns.js'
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
const deploymentOption=definitions.find(o=>o.def.id==='unique.deployment')
function eligible(skill){
  if(skill.function!=='Action')return false
  if(hasRule(skill,'unique.deployment'))return true
  return deploymentOption && allowsStunt(skill) && !stuntIssue(skill,{...skill,tags:[...skill.tags,tagInstance(deploymentOption)]})
}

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
    if (!entries.has(key)) entries.set(key,{c,roller,actor,owner,getEntry,markOwner,key,name:entry.name,stunted:!hasRule(entry,'unique.deployment')})
  }
  function subordinate(c,item) {
    for(const source of item.actor.items){
      if(source.type!=='skill' || !source.system.portable)continue
      const shared=readItem(source).entry
      if(shared.function==='Action' && (hasRule(shared,'unique.shared') || hasRule(shared,'unique.shared-only')))
        add(c,item,()=>item.actor.items.has(source.id)?readItem(source).entry:undefined,item.actor)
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
      else if(!hasRule(entry,'unique.shared-only'))add(c,c.actor,() => c.actor.items.has(item.id) ? readItem(c.actor.items.get(item.id)).entry : undefined)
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
  },false,row.markOwner,undefined,row.roller,undefined,{combat,claim:row.claim,validate,stunt:!hasRule(row.getEntry(),'unique.deployment') && tagInstance(deploymentOption)})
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
function outstanding(rows) {
  return [...groupedSkills(rows)].map(([actor,skills])=>{
    const owner=skills[0].owner
    const name=actor.token?.name ?? actor.name
    return name+' · '+skillCount(skills)+(owner.isGM?'':' ('+owner.name+')')
  }).join(', ')
}
function sameChoices(reviewed,current) {
  const claims=new Set(reviewed.map(row=>row.claim))
  return current.length===claims.size && current.every(row=>claims.has(row.claim))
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
  for(const [actor,skills] of groupedSkills(own)){
    const group=el('div')
    group.className='prompt-summary'
    group.append(el('strong',actor.name+' · '+skillCount(skills)))
    for(const row of skills)group.append(button((row.roller===actor?row.name:row.roller.name+' · '+row.name)+(row.stunted?' · Stunt Deployment':''),()=>openRoll(combat,row)))
    group.append(button('Pass '+skillCount(skills),async()=>{
      if(!inDeployment(combat) || state(combat)!=='open' || assignee(actor)?.id!==user.id)return refresh(combat)
      const current=(await remaining(combat)).filter(r=>r.actor===actor)
      if(!sameChoices(skills,current))return refresh(combat)
      await actor.setFlag('mutts','deploymentPassed.'+combat.id,true)
      await refresh(combat)
    }))
    list.append(group)
  }
  if (user.isGM) {
    const others = [...new Set(rows.filter(r => r.owner.id !== user.id).map(r => r.owner.name))]
    if (others.length) list.append(el('p','Awaiting '+others.join(', ')+'.'))
    if (!rows.length) list.append(el('p','Deployment review is complete.'))
    list.append(button('Continue to Next Round',async () => {
      const current=await remaining(combat)
      if(current.length){
        const owners=outstanding(current)
        const ok=await confirmPrompt('End Deployment?',combat.scene?.name,
          'Continuing ends the remaining 0 AP uses. '+owners+'.',
          'End Deployment')
        if(!ok)return
        const latest=await remaining(combat)
        if(!sameChoices(current,latest) || owners!==outstanding(latest))return refresh(combat)
      }
      if (state(combat)==='open' && inDeployment(combat)) await combat.nextRound({finishDeployment:true})
    }))
  }
}

function sameTurn(combat,step) {
  return inDeployment(combat) && combat.round===step.round && combat.turn===step.turn && combat.combatant?.id===step.combatant
}

function currentStep(combat) {
  return {combat:combat.id,round:combat.round,turn:combat.turn,combatant:combat.combatant?.id}
}

// Only a GM can see all outstanding uses, including those belonging to hidden combatants.
async function reviewAsGM(combat,step) {
  if (!opening.has(combat.id)) opening.set(combat.id,(async () => {
    if (state(combat)!=='open') {
      const rows=await remaining(combat)
      if (!sameTurn(combat,step) || state(combat)==='complete') return 'stale'
      if (!rows.length) return 'clear'
      await combat.setFlag('mutts','deploymentReview','open')
    }
    await refresh(combat,true)
    return 'open'
  })().finally(() => opening.delete(combat.id)))
  return opening.get(combat.id)
}

function finalOwnedTurn(combat,user) {
  return combat.combatant?.actor?.testUserPermission(user,'OWNER') &&
    combat.turns.slice(combat.turn+1).every(c=>combat.settings.skipDefeated && c.isDefeated)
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
      const confirmed=finish && state(combat)==='open'
      if (!confirmed && await reviewAsGM(combat,step)!=='clear') return combat
    } else if (!await requestPlayerReview(combat,step)) return combat
    // Foundry checks the native round/turn update on the initiating client.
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
