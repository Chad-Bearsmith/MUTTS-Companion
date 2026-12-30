import { lostRewards } from '@mutts/core/library/rewards'
import { availableSkills } from '@mutts/core/library/shared-skills'
import { entityPlay } from '@mutts/core/domain/play'
import { gameplayBackup, adjusted, currentScope, defeatIssue } from './play.js'
import { entryCard, universalRoll } from './sheet-model.js'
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
export const characters = user => globalThis.game.actors.filter(a => a.type === 'character' && a.testUserPermission(user,'OWNER'))

// Calculate on the owner's client for the picker, then independently on the GM
// for the public card. Only the chosen Skill and its adjusted total are shared.
export function contributions(actor,context='ordinary') {
  const {sheet,play} = gameplayBackup(actor).characters[0]
  const options = []
  const lost = lostRewards(reference,sheet.skills,play.root)
  function add(key,label,value,doc=actor,mark=actor) {
    if (Number.isSafeInteger(value.total)) options.push({key,label,value,doc,mark})
  }
  for (const id of play.root.defeated ? ['health'] : ['health','stamina']) add(id,id==='health'?'Health':'Stamina',universalRoll(sheet,play.root,id,context))
  function collect(owner,doc=actor) {
    const state = entityPlay(play,owner?.id)
    // Contributing to a group check is voluntary, never an Automatic Reaction.
    if (defeatIssue({record:{play},state,independent:owner})) return
    const prefix = owner ? owner.name+' · ' : ''
    const skills = availableSkills(sheet.skills,owner)
    const expended = owner ? lostRewards(reference,skills,state) : lost
    for (const skill of skills) {
      if (expended.has(skill.id) || lost.has(skill.id)) continue
      if (['Passive','Independent'].includes(skill.function)) continue
      const card = entryCard(skill,skill.id,{sheet,state,editable:true})
      if (!card.rollable) continue
      const mark = owner && owner.entity?.skills.some(s => s.id===skill.id) ? doc : actor
      const value = card.inspect(context)
      if (mark !== doc) value.profile = rollProfile(skill,{...state,improvement:play.root.improvement},sheet.sheetType)
      add(JSON.stringify([owner?.id,skill.id]),prefix+skill.name,value,doc,mark)
    }
  }
  collect()
  for (const item of actor.items) {
    if (item.type !== 'skill') continue
    const {entry} = readItem(item)
    if (entry.function !== 'Independent' || lost.has(entry.id)) continue
    const state = entityPlay(play,entry.id)
    const card = entryCard(entry,item.id,{sheet,state:play.root,editable:true},state.effects)
    add(JSON.stringify([entry.id,'health']),entry.name+' · Health',card.inspect(context),item,actor)
    collect(entry,item)
  }
  const value = adjusted(25,{id:'untrained'},play.root.effects,context)
  if (!play.root.defeated) add('untrained','Untrained',{...value,base:25,profile:{tags:[],targetIds:[]}})
  return options
}

function inspect(data,user) {
  if (!user) throw new Error('The contributing user is unavailable.')
  const actor = characters(user).find(a => a.id === data.actor)
  if (!actor) throw new Error('Choose a Character you own.')
  const context = data.context === 'other-target' ? 'other-target' : 'ordinary'
  const option = contributions(actor,context).find(o => o.key === data.key)
  if (!option) throw new Error('Choose an available Skill.')
  const row = {actor:actor.id,name:actor.name,key:option.key,label:option.label,user:user.id,
    total:option.value.total,untrained:option.key==='untrained',context}
  return {row,actor,...option}
}

const stale = 'Contributions changed. Review the updated card.'
async function finish(message,state,check,option,mode) {
  const {actor,doc,mark,value:{profile,base,modifiers}} = option
  const queued = nextModes(doc)
  const groups = fortuneGroups(groupsOf(currentScope(doc).state.effects),profile)
  const effective = rollMode(groups,{...profile,...queued},mode)
  const {roll,snapshot} = await evaluateSkillRoll({
    name:titleOf(state),...(profile.fn==='Independent' && {fn:profile.fn}),skillName:profile.skillName ?? check.roller.label,skillId:profile.skillId,
    flawTags:profile.flawTags,flawSkillTags:profile.flawSkillTags,
    improvement:profile.improvement,displayTags:[],effects:[],skipAP:true,
    context:check.roller.label,base,roller:doc.uuid,fortune:fortuneTasks(doc,groups,effective),
    usedNextModes:queued.ids,mode:effective,total:check.total,difficulty:state.difficulty,stunt:0,
    modifiers:[...modifiers,{name:'Contributions',amount:check.bonus,sources:[check.sum+' ÷ 5']}],
    sceneRevision:actor.getFlag('mutts','cleanupRevision')??'initial'
  })
  if (snapshot.critical) snapshot.criticalChoiceRequired=true
  const speaker=globalThis.ChatMessage.getSpeaker({actor,alias:doc.name})
  const data=cardData(snapshot,speaker,doc)
  await message.update({content:data.content,speaker,rolls:[roll.toJSON()],
    'flags.mutts.groupRoll':{...state,phase:'result'},'flags.mutts.groupFlaws':true,'flags.mutts.rollCard':snapshot,'flags.mutts.rolledSkill':snapshot.name})
  // Updating an invitation does not fire the normal createChatMessage hooks.
  await consumeRollModes(message)
  await settleCancelledFortune(message)
  if (snapshot.critical && snapshot.improvement==='Unmarked') {
    await markCritical(mark,snapshot)
    await message.update({'flags.mutts.rollCard.improvement':snapshot.improvement})
  }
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
    const fresh = state.rows.map(r=>inspect(r,game.users.get(r.user)))
    const rows = fresh.map(o=>o.row)
    if (JSON.stringify(rows)!==JSON.stringify(state.rows)) {
      state.rows=rows
      state.phase='open'
      await message.setFlag('mutts','groupRoll',{...state,revision:state.revision+1})
      throw new Error(stale)
    }
    const check = groupCheck(rows,state.initiator,data.job==='roll'?state.chosen:data.chosen,state.difficulty)
    if (!check.roller || (!state.initiator && check.eligible.length>1 && !check.eligible.some(r=>r.actor===data.chosen) && data.job==='finalize'))
      throw new Error('Choose one of the tied rollers.')
    if (data.job==='roll') {
      await finish(message,state,check,fresh.find(o=>o.row.actor===check.roller.actor),data.mode)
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
}
