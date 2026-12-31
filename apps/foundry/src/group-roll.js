import {rollExpired} from './roll-status.js'
import {tagVariableValue} from '@mutts/core/library/reference'
import { inActiveCombat } from './encounter.js'
import { bareName } from '@mutts/core/domain/bound-name'
import { lostRewards } from '@mutts/core/library/rewards'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { entityPlay } from '@mutts/core/domain/play'
import { skillRestriction } from '@mutts/core/library/passive-conditions'
import { nonAPCosts } from './payment.js'
import { prepareDebit } from './skill-debit.js'
import { commitReceipt } from './card-receipt.js'
import { documentUpdate } from './cleanup.js'
import { gameplayBackup, untrainedValue, currentScope, defeatIssue, thresholds, checkStateCosts } from './play.js'
import { entryCard } from './sheet-model.js'
import { readItem, reference } from './exchange.ts'
import { evaluateSkillRoll, markCritical, cardData } from './roll.js'
import { rollProfile } from './chat-card.js'
import { groupsOf } from './effect-panel.js'
import { fortuneGroups } from './effect-rules.js'
import { fortuneTasks, rollMode } from './fortune.js'
import { settleCancelledFortune } from './effect-actions.js'
import { consumeRollModes, nextModes, commitCritical } from './critical.js'
import { groupCheck, canManage, canRoll } from './group-check.js'

export const titleOf = state => state.initiator ? 'Assisting Skill Roll' : 'Group Skill Roll'
const channel = 'mutts.participate'
export const characters = user => globalThis.game.actors.filter(a => a.type === 'character' && a.testUserPermission(user,'OWNER') && !inActiveCombat(a))

// Calculate on the owner's client for the picker, then independently on the GM
// for the public card. Only the chosen Skill and its adjusted total are shared.
export function contributions(actor) {
  if (inActiveCombat(actor)) return []
  const {sheet,play} = gameplayBackup(actor).characters[0]
  const options = []
  const lost = lostRewards(reference,sheet.skills,play.root)
  function add(key,label,value,doc=actor,mark=actor,tags=[]) {
    if (Number.isSafeInteger(value.total)) options.push({key,label,value,doc,mark,tags})
  }
  function collect(owner,doc=actor) {
    const state = entityPlay(play,owner?.id)
    // Contributing to a group check is voluntary, never an Automatic Reaction.
    if (defeatIssue({record:{play},state,independent:owner})) return
    const prefix = owner ? owner.name+' · ' : ''
    const skills = availableSkills(sheet.skills,owner)
    const expended = owner ? lostRewards(reference,skills,state) : lost
    const first = options.length
    for (const skill of skills) {
      if (expended.has(skill.id) || lost.has(skill.id)) continue
      if (skill.function !== 'Expertise') continue
      if (skillRestriction(skill,state,reference,()=>thresholds(doc,{sheet,play},state,owner).defeat)) continue
      const card = entryCard(skill,skill.id,{sheet,state,editable:true})
      if (!card.rollable) continue
      const mark = owner && owner.entity?.skills.some(s => s.id===skill.id) ? doc : actor
      const value = card.inspect('ordinary')
      if (mark !== doc) value.profile = rollProfile(skill,{...state,improvement:play.root.improvement},sheet.sheetType)
      try { checkStateCosts(state,nonAPCosts(value.profile.costs)) }
      catch { continue }
      add(JSON.stringify([owner?.id,skill.id]),skill.name,value,doc,mark,skill.tags)
    }
    // Only eligible names within the same Character or Independent can collide.
    const groups = new Map()
    for (const option of options.slice(first)) {
      const name = bareName(option.label).toLowerCase()
      if (!groups.has(name)) groups.set(name,[])
      groups.get(name).push(option)
    }
    for (const group of groups.values()) group.forEach((option,index)=>{
      option.label = prefix + option.label + (group.length > 1 ? ' · Skill ' + (index+1) : '')
    })
  }
  collect()
  for (const item of actor.items) {
    if (item.type !== 'skill') continue
    const {entry} = readItem(item)
    if (entry.function !== 'Independent' || lost.has(entry.id)) continue
    collect(entry,item)
  }
  const value = untrainedValue(play.root.effects)
  if (!play.root.defeated) add('untrained','Untrained',value)
  // Compare the complete labels after adding the built-in fallback and
  // Independent names. Equal labels can still identify different owners.
  const byLabel = new Map()
  for (const option of options) {
    const name = bareName(option.label).toLowerCase()
    if (!byLabel.has(name)) byLabel.set(name,[])
    byLabel.get(name).push(option)
  }
  for (const duplicates of byLabel.values()) {
    if (duplicates.length < 2) continue
    const owners = [...new Set(duplicates.map(o=>o.doc))]
    for (const option of duplicates) {
      if (option.key==='untrained') continue
      option.label += owners.length > 1 ? ' · Independent ' + (owners.indexOf(option.doc)+1) : ' · Expertise'
    }
  }
  return options
}

function inspect(data,user,existing=false) {
  const actor = user && characters(user).find(a => a.id === data.actor)
  if (!actor && !existing) throw new Error('Choose a Character you own outside combat.')
  const option = actor && contributions(actor).find(o => o.key === data.key)
  if (!option && existing) return {row:{...data,unavailable:true,total:null}}
  if (!option) throw new Error('Choose an available Skill.')
  const row = {actor:actor.id,name:actor.name,key:option.key,label:option.label,user:user.id,
    total:option.value.total,untrained:option.key==='untrained'}
  return {row,actor,...option}
}

const stale = 'Contributions changed. Review the updated card.'
// Never serialize a contributor's private terms into the public invitation.
export function contributionTerms(option){
  const tags=option.tags??[]
  const numbered=tags.find(t=>t.reference?.definitionId==='restriction.delayed-n')
  const turns=numbered && Number(tagVariableValue(numbered,'N'))
  const flexible=!numbered && tags.some(t=>t.reference?.definitionId==='unique.delay')
  const costs=nonAPCosts(option.value.profile.costs).map(c=>c.label)
  return {turns,flexible,costs}
}

async function finish(message,state,check,option,mode,timing) {
  const terms=contributionTerms(option)
  if(terms.flexible ? !['now','later'].includes(timing) : timing==='later')throw new Error(stale)
  const {actor,doc,mark,value:{profile,base,modifiers}} = option
  const queued = nextModes(doc)
  const groups = fortuneGroups(groupsOf(currentScope(doc).state.effects),profile)
  const effective = rollMode(groups,{...profile,...queued},mode)
  const {roll,snapshot} = await evaluateSkillRoll({
    name:titleOf(state),fn:profile.fn??'Untrained',skillName:profile.skillName ?? check.roller.label,skillId:profile.skillId,
    flawTags:profile.flawTags,flawSkillTags:profile.flawSkillTags,
    weak:profile.weak,minimal:profile.minimal,
    improvement:profile.improvement,displayTags:[],effects:[],skipAP:true,
    context:check.roller.label,base,roller:doc.uuid,fortune:fortuneTasks(doc,groups,effective),
    usedNextModes:queued.ids,mode:effective,total:check.total,difficulty:state.difficulty,stunt:0,
    modifiers:[...modifiers,{name:'Contributions',amount:check.bonus,sources:[check.sum+' ÷ 5']}],
    sceneRevision:actor.getFlag('mutts','cleanupRevision')??'initial'
  })
  snapshot.previousEncounter=actor.getFlag('mutts','combatEntry')?.id??null
  if(terms.turns || timing==='later')snapshot.delay={
    when:terms.turns?'Beginning of your turn after '+terms.turns+' turn(s)':'Indefinitely',targets:'now'
  }
  if (snapshot.critical) snapshot.criticalChoiceRequired=true
  const speaker=globalThis.ChatMessage.getSpeaker({actor,alias:doc.name})
  const data=cardData(snapshot,speaker,doc)
  const result={content:data.content,speaker,rolls:[roll.toJSON()],
    'flags.mutts.groupRoll':{...state,phase:'result'},'flags.mutts.groupFlaws':true,'flags.mutts.rollCard':snapshot,'flags.mutts.rolledSkill':snapshot.name}
  const costs=nonAPCosts(profile.costs)
  if(inActiveCombat(actor) || rollExpired(snapshot))throw new Error(stale)
  if(!costs.length)await message.update(result)
  else {
    // The invitation already exists. Update it in the same guarded batch
    // as the debit. Group Critical choices remain separate from Skill costs.
    await commitReceipt(doc,message.id+'_payment','Skill Cost',()=>{
      const live=message.getFlag('mutts','groupRoll')
      const fresh=inspect(option.row,globalThis.game.users.get(option.row.user),true)
      if(live.phase!=='ready'||live.revision!==state.revision||fresh.doc!==doc||
          fresh.row.total!==option.row.total||JSON.stringify(contributionTerms(fresh))!==JSON.stringify(terms)||JSON.stringify(nonAPCosts(fresh.value.profile.costs))!==JSON.stringify(costs))
        throw new Error(stale)
      const debit=prepareDebit(doc,{skillId:profile.skillId,costs})
      snapshot.costReceipt=debit.details
      debit.operations.push(documentUpdate(message,result))
      return debit
    })
  }
  // Updating an invitation does not fire the normal createChatMessage hooks.
  await consumeRollModes(message)
  await settleCancelledFortune(message)
  if (snapshot.critical && snapshot.improvement==='Unmarked') {
    await markCritical(mark,snapshot)
    await message.update({'flags.mutts.rollCard.improvement':snapshot.improvement})
  }
}

async function refreshRows(message,state) {
  const fresh = state.rows.map(r=>inspect(r,globalThis.game.users.get(r.user),true))
  const rows = fresh.map(o=>o.row)
  if (JSON.stringify(rows)===JSON.stringify(state.rows)) return fresh
  Object.assign(state,{rows,phase:'open',chosen:state.initiator,revision:state.revision+1})
  await message.setFlag('mutts','groupRoll',state)
}

async function execute(data,user) {
  const {game,ChatMessage} = globalThis
  if (!game.user.isActiveGM || !user?.active) throw new Error('An active GM is required.')
  if (data.job==='create') {
    if (!data.actor && !user.isGM) throw new Error('Only the GM can start a Group Skill Roll.')
    const row = data.actor && inspect(data,user).row
    if (!Number.isSafeInteger(data.difficulty)) throw new Error('Enter a whole Difficulty Modifier.')
    const state = {creator:user.id,initiator:row?.actor??null,phase:'open',revision:0,chosen:row?.actor??null,
      description:String(data.description??'').trim().slice(0,90),difficulty:data.difficulty,
      rows:row?[row]:[],invites:[]}
    const message = await ChatMessage.create({speaker:{alias:row?.name??user.name},content:titleOf(state),flags:{mutts:{groupRoll:state}}})
    return message.id
  }
  const message = game.messages.get(data.id)
  const current = message?.getFlag('mutts','groupRoll')
  if (!message?.author?.isGM || !current || !message.visible || !message.isContentVisible) throw new Error('Roll unavailable.')
  const state = globalThis.structuredClone(current)
  const manager = canManage(state,user)
  if(data.job==='release' && state.phase==='result'){
    const roll=message.getFlag('mutts','rollCard')
    const member=state.rows.find(r=>r.actor===state.chosen)
    const actor=member && game.actors.get(member.actor)
    if(!actor || (!user.isGM && (member.user!==user.id || !actor.testUserPermission(user,'OWNER'))) ||
        !roll?.delay || roll.delay.released || roll.delay.when!=='Indefinitely' ||
        (roll.criticalChoiceRequired && !roll.criticalChoice) || rollExpired(roll) || inActiveCombat(actor))
      throw new Error('This delay is unavailable.')
    await message.update({'flags.mutts.rollCard.delay.released':true,'flags.mutts.rollCard.eventScope':'table'})
    return true
  }
  if (data.job==='critical' && state.phase==='result') {
    const roll = message.getFlag('mutts','rollCard')
    const member = state.rows.find(r=>r.actor===state.chosen)
    const allowed = () => roll?.criticalChoiceRequired && roll.degrees>=0 && member?.user===user.id &&
      game.actors.get(member.actor)?.testUserPermission(user,'OWNER')
    if (!allowed()) throw new Error('The designated roller must choose this outcome.')
    await commitCritical(message,roll,data.choice,allowed)
    return true
  }
  if (state.phase==='result' || state.phase==='cancelled') throw new Error('This roll has ended.')
  const own = state.rows.find(r=>r.actor===data.actor)
  const invited = state.invites.find(i=>i.user===user.id)
  if (data.job==='roll' || data.job==='finalize') {
    if (state.revision!==data.revision) throw new Error(stale)
    if (data.job==='roll' ? !canRoll(state,user) : !manager || state.phase!=='open') throw new Error('This action is unavailable.')
    if (state.rows.length<2 || state.invites.some(i=>i.pending)) throw new Error('Wait for replies or cancel outstanding requests.')
    const fresh = await refreshRows(message,state)
    const rows = state.rows
    const missing = rows.filter(r=>r.unavailable)
    if (missing.length) throw new Error(missing.map(r=>r.name+' · '+r.label).join(', ')+' unavailable. Choose an available Skill.')
    if (!fresh) throw new Error(stale)
    const check = groupCheck(rows,state.initiator,data.job==='roll'?state.chosen:data.chosen,state.difficulty)
    if (!check.roller || (!state.initiator && check.eligible.length>1 && !check.eligible.some(r=>r.actor===data.chosen) && data.job==='finalize'))
      throw new Error('Choose one of the tied rollers.')
    if (data.job==='roll') {
      await finish(message,state,check,fresh.find(o=>o.row.actor===check.roller.actor),data.mode,data.timing)
      return true
    }
    state.chosen=check.roller.actor
    state.phase='ready'
  } else if (manager && data.job==='cancel') state.phase='cancelled'
  else if (manager && data.job==='reopen') state.phase='open'
  else if (state.phase!=='open') throw new Error('Contributions have closed.')
  else if (data.job==='invite' && manager) {
    for (const player of game.users) {
      if (!player.active || player.id===user.id || !data.users.includes(player.id) ||
          state.rows.some(r=>r.user===player.id) || !characters(player).length) continue
      state.invites=state.invites.filter(i=>i.user!==player.id)
      state.invites.push({user:player.id,name:player.name,pending:true})
    }
  } else if (data.job==='dismiss' && manager) state.invites=state.invites.filter(i=>i.user!==data.user)
  else if (data.job==='decline' && invited?.pending) invited.pending=false
  else if (data.job==='withdraw' && own && (manager || own.user===user.id) && own.actor!==state.initiator)
    state.rows=state.rows.filter(r=>r!==own)
  else if (data.job==='join') {
    if (own && own.user!==user.id || !user.isGM && state.rows.some(r=>r.user===user.id && r!==own))
      throw new Error('Already participating.')
    const {row}=inspect(data,user)
    if (own) state.rows[state.rows.indexOf(own)]=row
    else state.rows.push(row)
    state.invites=state.invites.filter(i=>i.user!==user.id)
  } else throw new Error('This action is unavailable.')
  state.revision++
  await message.setFlag('mutts','groupRoll',state)
  return true
}

// A single active GM serializes concurrent replies. Foundry authenticates the
// querying user. Never accept totals, outcome data or document paths from a client.
let queue = Promise.resolve()
function route(data,{user}) {
  const job=queue.then(()=>execute(data,user))
  queue=job.catch(()=>{})
  return job
}
export function participate(data) {
  const {game}=globalThis
  if (game.user.isActiveGM) return route(data,{user:game.user})
  if (!game.users.activeGM) throw new Error('A GM must be online to coordinate this roll.')
  return game.users.activeGM.query(channel,data)
}
export function registerParticipation() {
  globalThis.CONFIG.queries[channel]=route
  // Serialize updates with player replies and recheck pending cards on GM reconnect.
  function refresh(doc) {
    if (!globalThis.game.ready || !globalThis.game.user.isActiveGM) return
    const id = doc?.actor?.id ?? doc?.parent?.id ?? doc?.id
    const pending = globalThis.game.messages.filter(m=>{
      const state=m.flags.mutts?.groupRoll
      return m.author?.isGM && ['open','ready'].includes(state?.phase) &&
        (!id || state.rows.some(r=>r.actor===id))
    })
    if (!pending.length) return
    queue=queue.then(async()=>{
      for (const message of pending) {
        const state=message.getFlag('mutts','groupRoll')
        if (globalThis.game.user.isActiveGM && ['open','ready'].includes(state?.phase))
          await refreshRows(message,globalThis.structuredClone(state))
      }
    }).catch(error=>globalThis.console.error('MUTTS | Unable to refresh contributions',error))
  }
  for (const type of ['Actor','Item','ActiveEffect']) for(const action of ['create','update','delete'])
    globalThis.Hooks.on(action+type,refresh)
  for (const hook of ['ready','createCombatant','deleteCombatant','updateCombatant','updateCombat','deleteCombat'])
    globalThis.Hooks.on(hook,()=>refresh())
}
