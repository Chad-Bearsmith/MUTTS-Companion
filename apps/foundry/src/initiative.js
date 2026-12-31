import { deleteField } from './field-deletion.js'
import {reviewAdvance} from './turn-boundary.js'
import { startPending,rememberDefeatedParticipants } from './turns.js'
import { advanceDeploymentRound, resumedPlacement } from './deployment.js'
import {startWithSchedule} from './combat-phases.js'
import { fortuneReview } from './fortune.js'
import { initiativeScore } from './dice.ts'
import { universalRoll } from './sheet-model.js'
import { gameplayBackup } from './play.js'
import { cardData, evaluateSkillRoll, markCritical } from './roll.js'
import { el, field, difficultyField, choose, button, promptActions, sheetDialog } from './controls.js'

function stamina(c) {
  if (!c.actor || c.actor.type==='environment' || c.token?.getFlag('mutts','independentItem')) return null
  const {sheet,play} = gameplayBackup(c.actor).characters[0]
  if (play.root.defeated || c.isDefeated) return null
  const {base,total,modifiers,profile} = universalRoll(sheet,play.root,'stamina','initiative')
  return {base,total,modifiers,...profile}
}

function modal(dialog) {
  document.body.append(dialog)
  const closed = new Promise(resolve => dialog.addEventListener('close',() => {
    dialog.remove()
    resolve()
  },{once:true}))
  dialog.showModal()
  return closed
}

async function review(combat, ids, bulk) {
  const members=[...new Set(ids)].map(id=>combat.combatants.get(id)).filter(c=>c?.isOwner)
  const dialog=sheetDialog('Roll Initiative','Combat Tracker')
  dialog.classList.add('mutts-initiative')
  const entries = []
  for (const c of members) {
    const id=c.id
    const section = el('details')
    section.open = !bulk && members.length === 1
    dialog.append(section)
    const heading=el('summary',c.name);section.append(heading)
    const value = stamina(c)
    if (value?.total == null) {
      const reason=c.token?.getFlag('mutts','independentItem') ? 'Uses Parent Initiative' : 'Stamina Unavailable'
      section.replaceWith(el('p',c.name+' · '+reason))
      continue
    }
    const fields = el('div')
    fields.className = 'initiative-fields'
    section.append(fields)
    const difficulty = difficultyField(fields)
    const mode = choose(fields,'Roll Mode',[['ordinary','Ordinary'],['advantage','Advantage'],['disadvantage','Disadvantage']])
    const fortunes=fortuneReview(c.actor,value,mode,section)
    const preview = el('small')
    section.append(preview)
    const refresh = () => {
      const total = value.total + difficulty.valueAsNumber
      heading.textContent=[c.name,'Stamina '+(Number.isSafeInteger(total)?total:'—'),fortunes.mode()==='ordinary'?null:fortunes.mode()].filter(Boolean).join(' · ')
      preview.textContent = ['Base Stamina '+value.base,
        ...value.modifiers.map(m => m.name+' '+m.amount+' ('+m.sources.join(', ')+')')].join(' · ')
    }
    mode.onchange = difficulty.oninput = refresh
    refresh()
    entries.push({id,fortunes,mode,difficulty,initiative:c.initiative,oldRoll:c.getFlag('mutts','initiativeRoll')?.id})
  }
  if (!entries.length) {
    if (members.length) globalThis.ui.notifications.info('No combatant with an available Stamina roll.')
    return []
  }
  let selections = []
  dialog.append(promptActions(dialog,button(bulk?'Roll Initiative ('+entries.length+')':'Roll Initiative',() => {
    selections = entries.map(({id,fortunes,difficulty,initiative,oldRoll}) => {
      if (!Number.isSafeInteger(difficulty.valueAsNumber)) throw new Error('Enter a whole-number difficulty for each combatant.')
      return {id,fortune:fortunes(),usedNextModes:fortunes.nextModes,mode:fortunes.mode(),difficulty:difficulty.valueAsNumber,initiative,oldRoll}
    })
    dialog.close()
  })))
  await modal(dialog)
  return selections
}

function tieTotal(c) {
  return c.getFlag('mutts','initiativeRoll')?.total ?? stamina(c)?.total ?? null
}

function tieSignature(members) {
  return members.map(c => c.id+':'+(c.getFlag('mutts','initiativeRoll')?.id ?? '')).sort().join('|')
}

function order(c) {
  const flag = c.getFlag('mutts','tieOrder')
  if (!flag || flag.score !== c.initiative || flag.total !== tieTotal(c)) return Infinity
  const members = c.parent.combatants.filter(other => other.initiative === c.initiative && tieTotal(other) === flag.total)
  return flag.group === tieSignature(members) ? flag.rank : Infinity
}

function group(combat,c,gm) {
  const equal=combat.turns.filter(other=>(gm||other.visible)&&other.initiative===c.initiative)
  if(equal.length<2)return equal
  const total=tieTotal(c)
  return equal.filter(other=>other===c||tieTotal(other)===total)
}

function chooseOrder(combat,members) {
  const dialog = sheetDialog('Set Tied Turn Order')
  const fields = members.map((c,i) => field(dialog,c.name,i+1,'number'))
  const signature = tieSignature(members)
  const original = members.map(c=>[c.id,c.initiative,tieTotal(c)])
  dialog.append(promptActions(dialog,button('Save Order',async () => {
    if (!globalThis.game.user.isGM) throw new Error('Only a GM can set the tie order.')
    const tied = group(combat,members[0],true)
    const current = tied.map(c=>[c.id,c.initiative,tieTotal(c)])
    if (signature !== tieSignature(tied) || JSON.stringify(original)!==JSON.stringify(current)) throw new Error('The tie changed. Reopen the tracker control.')
    const ranks = fields.map(f=>f.valueAsNumber)
    if (new Set(ranks).size !== members.length || ranks.some(n=>!Number.isInteger(n)||n<1||n>members.length))
      throw new Error('Use each position from 1 to '+members.length+' once.')
    await combat.updateEmbeddedDocuments('Combatant',members.map((c,i)=>({_id:c.id,
      'flags.mutts.tieOrder':{score:c.initiative,total:tieTotal(c),group:signature,rank:ranks[i]}})),{turnEvents:false})
    dialog.close()
  })))
  return modal(dialog)
}

export function registerInitiative() {
  const {CONFIG,Hooks,game,foundry} = globalThis
  class MuttsCombat extends CONFIG.Combat.documentClass {
    startCombat(){return startWithSchedule(this,()=>super.startCombat())}

    nextTurn(...args){
      return reviewAdvance(this,()=>resumedPlacement(this)?this.nextRound():super.nextTurn(...args),startPending)
    }

    async nextRound({finishDeployment = false} = {}) {
      const move=()=>advanceDeploymentRound(this,finishDeployment,()=>super.nextRound())
      if(finishDeployment||this.getFlag('mutts','deploymentReview')==='open')return move()
      return reviewAdvance(this,move,startPending)
    }

    _sortCombatants(a,b) {
      if (a.initiative == null || a.initiative !== b.initiative) return super._sortCombatants(a,b)
      return (tieTotal(b) ?? -Infinity)-(tieTotal(a) ?? -Infinity) || order(a)-order(b) || 0
    }

    rollAll(options) {
      return super.rollAll({...options, bulk: true})
    }

    rollNPC(options) {
      return super.rollNPC({...options, bulk: true})
    }

    async rollInitiative(ids,{updateTurn=true,messageMode,messageOptions={},bulk=false}={}) {
      const selections = await review(this,typeof ids === 'string' ? [ids] : ids,bulk)
      const updates = [], messages = []
      for (const choice of selections) {
        const c = this.combatants.get(choice.id)
        if (!c?.isOwner || c.initiative !== choice.initiative ||
          c.getFlag('mutts','initiativeRoll')?.id !== choice.oldRoll) continue
        const value = stamina(c)
        if (value?.total == null) continue
        const total = value.total + choice.difficulty
        if (!Number.isSafeInteger(total)) throw new Error('The adjusted Stamina total is out of range.')
        const {roll,snapshot} = await evaluateSkillRoll({...value,total,roller:c.actor.uuid,fortune:choice.fortune,usedNextModes:choice.usedNextModes,name:'Stamina Initiative',context:'Initiative',
          mode:choice.mode,difficulty:choice.difficulty,stunt:0})
        await markCritical(c.actor,snapshot)
        snapshot.initiative = initiativeScore(snapshot)
        updates.push({_id:c.id,initiative:snapshot.initiative,'flags.mutts.initiativeRoll':{total,id:crypto.randomUUID()},'flags.mutts.tieOrder':deleteField()})
        const speaker = CONFIG.ChatMessage.documentClass.getSpeaker({actor:c.actor,token:c.token,alias:c.name})
        const data = foundry.utils.mergeObject({...messageOptions},cardData(snapshot,speaker,c.actor),{inplace:false})
        data.flags.core = {...data.flags.core,initiativeRoll:true}
        const message = await roll.toMessage(data,{create:false,messageMode:messageMode ?? (c.hidden?'gm':undefined)})
        if (messages.length) message.sound = null
        messages.push(message)
      }
      if (updates.length) {
        await this.updateEmbeddedDocuments('Combatant',updates,{turnEvents:false,...(!updateTurn && {combatTurn:this.turn})})
        await CONFIG.ChatMessage.documentClass.create(messages)
      }
      return this
    }
  }
  CONFIG.Combat.documentClass = MuttsCombat
  CONFIG.Combatant.documentClass = class extends CONFIG.Combatant.documentClass {
    static async _preDeleteOperation(documents, operation, user) {
      const allowed = await super._preDeleteOperation(documents, operation, user)
      if (allowed === false) return false
      if (user.isGM) await rememberDefeatedParticipants(operation.parent, documents)
    }

    async rollInitiative() {
      await this.parent.rollInitiative(this.id)
      return this
    }
  }
  Hooks.on('renderCombatTracker',(tracker,element) => {
    const combat = tracker.viewed
    if (!combat) return
    for (const row of element.querySelectorAll('[data-combatant-id]')) {
      const c = combat.combatants.get(row.dataset.combatantId)
      if (c?.initiative == null || row.querySelector('.mutts-tie')) continue
      const members = group(combat,c,game.user.isGM)
      if (members.length < 2) continue
      const label = Number.isFinite(order(c)) ? 'Tie order '+order(c) : 'Tied'
      const tag = game.user.isGM ? button(label,()=>chooseOrder(combat,members)) : el('small',label)
      tag.className = 'mutts-tie'
      tag.title = game.user.isGM ? 'Set turn order for tied combatants' : 'Equal Initiative and Stamina totals'
      tag.addEventListener('click',e=>e.stopPropagation())
      row.querySelector('.combatant-controls')?.append(tag)
    }
  })
}
