import {effectIndex} from './flaw-triggers.js'
import {settleDeparted} from './combat-recipients.js'
import {openCardPrompt} from './card-prompt.js'
import {groupKey,removalId,removalOptions} from './removal.js'
import {trackerSettings,reactionSetting} from './combat-settings.js'
// SRD · Reaction Skills. Use the visible scene and the same inspected Skill
// and payment dialog as the sheet. Never enumerate a non-owned sheet.
import { reactionHints, taskOutcome } from '@mutts/core/library/reactions'
import { canBypass } from '@mutts/core/library/skill-availability'
import { allowsStunt } from './stunting.js'
import { targetOffer, reactionFunding } from './reaction-preview.js'
import { isSharedSkill } from '@mutts/core/library/shared-skills'
import { eventRows, reactionScene, reactionToken, targetFacts } from './scene-recipients.js'
import { interposeLinks, linkedRolls, pendingRoll, childRolls, pendingChildren, eventOffer, eligibleEvent, reactionEvent, eventScope, recentEvents } from './reaction-events.js'
import { readItem } from './exchange.ts'
import { hasRule } from './declarations.js'
import { removed, tokenDoc } from './zone-position.js'
import { stableId, selectionId } from './card-history.js'
import { rollExpired, rollEncounter } from './roll-status.js'
import { icon } from './icons.js'
import { currentScope } from './play.js'
import { entryCard } from './sheet-model.js'
import { rollDialog } from './roll.js'
import { availability } from './skill-controls.js'
import { button, el, sheetDialog, showPanel } from './controls.js'

const waiting = new WeakMap()
export const waitingResponse = (message) => Boolean(waiting.get(message))
const mode = () => globalThis.game.settings.get('mutts', 'reactionMode')

export function reactionOptions(message, event, scene, includeManual=false, encounter) {
  // Table rolls have no tracker to collect a Pass. Never gate them on an
  // unattended response, or reopen a prior encounter's decisions.
  const flags=message.flags?.mutts
  if(!(encounter??globalThis.game.combat)?.started||(flags?.movement??flags?.rollCard)?.eventScope!==eventScope(undefined,encounter))return []
  scene=eventRows(scene,event)
  const facts=scene.map(row=>targetFacts(row,currentScope,false,encounter))
  const result = []
  for (const { doc, token, label, environment } of scene) {
    if (environment || !doc.isOwner || removed(doc,encounter)) continue
    const actor = doc.actor ?? doc
    const scope = currentScope(doc,undefined,encounter)
    const { state } = scope
    if (state.recoveryLocked) continue
    const items = Array.from(actor.items ?? []).filter((i) => i.type === 'skill' && i.system.portable)
    const entries = items.map((i) => readItem(i).entry)
    const children = doc.actor ? (readItem(doc).entry.entity?.skills ?? []) : []
    const skills = doc.actor
      ? [...children, ...entries.filter((s) => isSharedSkill(s))]
      : entries.filter((s) => !hasRule(s, 'unique.shared-only'))
    for (const entry of skills) {
      if (entry.function !== 'Reaction') continue
      const automatic = hasRule(entry, 'restriction.automatic')
      if (!includeManual && mode() === 'Manual' && !automatic) continue
      const offer = eventOffer(message, event, doc, entry, scope,true,encounter)
      if (!offer) continue
      // A blocked Skill with no legal waiver must not create a pending Move either.
      const status = availability(doc, entry, state,undefined,encounter)
      if (!canBypass(entry, status.blockers, allowsStunt(entry))) continue
      const remove = entry.tags.some(t => t.reference?.definitionId?.startsWith('effect.remove'))
      const tokens = scene.filter(r => !r.environment || remove).map(r => r.token)
      const targeted = targetOffer(offer, facts.find(r => r.key === token), facts, event, tokens)
      if (!targeted) continue
      const targets = scene.filter(r => targeted.value.includes(r.token))
      const markOwner = children.includes(entry) ? doc : actor
      // Only Improvement belongs to the owner of a shared Skill. All other
      // play state, including effects and costs, belongs to the responder.
      function reactionCard(skill, { record, state }) {
        const play = markOwner === doc ? state : { ...state, improvement: record.play.root.improvement }
        return entryCard(skill, skill.id, { sheet: record.sheet, state: play, editable: true })
      }
      const card = reactionCard(entry, scope)
      const funding = reactionFunding(doc, targeted.skill, scope,encounter)
      const unavailable = card.spent || status.expended || !funding
      const cost = funding?.value ?? 'Cost unavailable'
      const inspect = (...args) => {
        const latest =
          doc.actor && markOwner === doc
            ? readItem(doc).entry.entity?.skills
            : Array.from(actor.items)
                .filter((i) => i.type === 'skill' && i.system.portable)
                .map((i) => readItem(i).entry)
        const skill = latest.find((s) => s.id === entry.id)
        if (!skill || !doc.isOwner || (markOwner !== doc && !isSharedSkill(skill)))
          throw new Error('Reaction unavailable.')
        return reactionCard(skill, currentScope(doc)).inspect(...args)
      }
      result.push({
        actor,
        doc,
        label,
        entry,
        automatic,
        requiresStuntIgnore: status.blockers.length > 0 && !hasRule(entry,'unique.ignore'),
        omissions: funding && hasRule(entry,'unique.ignore')
          ? entry.tags.filter(t=>!funding.skill.tags.includes(t)||status.blockers.includes(t)).map(t=>t.id)
          : [],
        unavailable,
        cost,
        card,
        targets,
        inspect,
        markOwner,
      })
    }
  }
  return result.sort((a, b) => Number(b.automatic) - Number(a.automatic))
}

// Coalesce simultaneous renders of the same card (chat, popout and prompt).
// Commits always query afresh.
const rendering = new WeakMap()
function displayHold(message) {
  const running = rendering.get(message)
  if (running) return running
  const check = authoritativeHold(message).finally(() => rendering.delete(message))
  rendering.set(message, check)
  return check
}
const query = 'mutts.reactionHold'
const visibilityQuery='mutts.visibleReactions'
const readyQuery='mutts.reactionClientReady'
const required = (rows) => rows.some((r) => !r.unavailable && (r.automatic || mode() === 'Guided'))
const playerOwners = (actor) =>
  Array.from(globalThis.game.users ?? []).filter((u) => !u.isGM && actor.testUserPermission(u, 'OWNER'))
const rolling = new Set()
async function launch(message, event, r) {
  const key = JSON.stringify([message.id, r.doc.uuid, r.entry.id])
  if (rolling.has(key)) return
  rolling.add(key)
  try {
    const current = await reactionEvent(message)
    if (
      !current ||
      !eligibleEvent(message, current, r.doc, r.entry) ||
      JSON.stringify(current) !== JSON.stringify(event)
    )
      throw new Error('Review this trigger again.')
    const verify=async()=>{
      if(!(await controlledResponses(message,[r])).length)
        throw new Error('This Reaction is now controlled by its owner.')
    }
    await verify()
    return await rollDialog(
      r.actor,
      r.entry.name,
      r.inspect,
      false,
      r.markOwner,
      undefined,
      r.doc,
      undefined,
      undefined,
      message.id,
      r.automatic,
      !r.automatic && globalThis.game.user.isActiveGM ? verify : undefined,
    )
  } finally {
    rolling.delete(key)
  }
}

// Only the active GM sees every participant. Return a Boolean, never hidden
// token data, names, Skills or the number of unobserved responders.
async function localHold(message,seen=new Set(),encounter) {
  if(seen.has(message.id))return false
  seen.add(message.id)
  if (linkedRolls(message).some((l) => l.pending)) return true
  const scene = reactionScene(encounter)
  const event = await reactionEvent(message, scene,encounter)
  if(event && required(reactionOptions(message,event,scene,false,encounter)))return true
  for(const child of childRolls(message)){
    if(await localHold(child,seen,encounter))return true
  }
  return false
}
async function authoritativeHold(message) {
  const { game } = globalThis
  if (game.user.isGM || !game.combat?.started) return localHold(message)
  const gm = game.users.activeGM
  if (!gm) throw new Error('Awaiting GM connection to check Reactions.')
  return (await gm.query(query, { id: message.id })) !== false
}
export async function requireResponses(message) {
  if (await authoritativeHold(message)) throw new Error('Resolve Reactions first.')
}
// A Recurring or Regenerate occurrence is the Reaction signal. Its controls
// live on the original Skill receipt or turn prompt, even after a reload.
export async function effectSource(event){
  const messages=globalThis.game.messages
  const source=messages.get(event.sourceCard)
  if(source?.visible && source.isContentVisible)return source
  const doc=tokenDoc(globalThis.fromUuidSync(event.token))
  if(!doc?.isOwner)return
  for(const [key,receipt] of Object.entries(doc.getFlag('mutts','cardReceipts')??{})){
    if(!receipt.task || event.eventKey!==await stableId(doc.uuid+'/'+key+'_event'))continue
    return messages.get(key.split('_')[0])
  }
}
export async function finishReactionWindow(combat) {
  if (!globalThis.game.user.isGM) return
  for(const m of globalThis.game.messages??[]){
    const {movement,rollCard:roll}=m.flags?.mutts??{}
    if(!m.visible || !m.isContentVisible || (movement??roll)?.eventScope!==eventScope())continue
    if(movement?.pending || roll && !rollExpired(roll) && (!roll.delay || roll.delay.released) &&
      (roll.funding&&!roll.costReceipt || (roll.triggerMessage || roll.taskRoll) && pendingRoll(m))){
      const source=movement?.effect ? await effectSource(movement) : m
      if(source)await openCardPrompt(source)
      throw new Error(movement?.effect ? 'Resolve '+movement.effect+' on the original card first.' : 'Resolve the pending event first.')
    }
  }
  const closed = []
  for (const [id, event] of await recentEvents()) {
    const message = globalThis.game.messages.get(id)
    if (!message) continue
    await requireResponses(message)
    if (event.outcomes) closed.push(id)
  }
  if (closed.length) {
    const old = combat.getFlag('mutts', 'closedEvents') ?? []
    const ids = old.filter((id) => {
      const flags = globalThis.game.messages.get(id)?.flags?.mutts
      return (flags?.movement ?? flags?.rollCard)?.eventScope === eventScope()
    })
    await combat.setFlag('mutts', 'closedEvents', [...new Set([...ids, ...closed])])
  }
}
// Save a pass on the responding document, never on behalf of the whole
// Character. A Player and GM can own different offers for the same event.
export async function passFor(actors,message,key,shown){
  const other=actors.filter(a=>globalThis.game.user.isGM && playerOwners(a).length)
  if(other.length&&!globalThis.confirm('Pass for '+other.map(a=>a.name).join(', ')+'?'))return
  const scene=reactionScene(),event=await reactionEvent(message,scene)
  if(!event || key!==message.id+'/'+(event.outcomes?'After Resolution':'Before Resolution'))
    throw new Error('Review the trigger again.')
  const live=reactionOptions(message,event,scene).filter(r=>actors.includes(r.actor)&&!r.unavailable&&!r.automatic)
  const owned=await controlledResponses(message,live)
  const requested=(shown??owned).filter(r=>actors.includes(r.actor)&&!r.automatic&&!r.unavailable)
  if(!requested.length || requested.some(row=>!owned.some(r=>r.doc.uuid===row.doc.uuid && r.entry.id===row.entry.id)))
    throw new Error('Reaction ownership changed. Review the pending Reactions.')
  for(const doc of new Set(requested.map(r=>r.doc))){
    const rows=requested.filter(r=>r.doc===doc)
    const prev=doc.getFlag('mutts','reactionPasses')??[]
    const stamps=rows.map(r=>key+'/'+doc.uuid+'/'+r.entry.id)
    await doc.setFlag('mutts','reactionPasses',[...prev.filter(p=>!stamps.includes(p)).slice(-99),...stamps])
  }
  return true
}
function passableActors(rows) {
  return [...new Set(rows.map((r) => r.actor))].filter(
    (a) =>
      rows.some((r) => r.actor === a && !r.automatic) &&
      !rows.some((r) => r.actor === a && r.automatic && !r.unavailable),
  )
}
// SRD 50 · A task has no declared targets or per-target effects to apply.
// Publish the final outcome once on the original receipt, after Reactions.
function recordedTaskCombat(message){
  const {game}=globalThis,roll=message.flags?.mutts?.rollCard
  if(!game.user.isActiveGM || !roll?.taskRoll || !message.visible || !message.isContentVisible)return
  const combat=game.combats?.get?.(rollEncounter(roll))
  if(!combat?.started || combat.active===false || !combat.scene?.tokens ||
    roll.eventScope!==eventScope(undefined,combat) || rollExpired(roll) ||
    message.speaker?.scene && message.speaker.scene!==combat.scene.id)return
  return combat
}

// The GM can be viewing a different map while the roller passes. Only
// inspect the recorded Scene, never change the GM's canvas or proxy a Pass.
export async function settleRemoteTask(message,version=generation){
  const roll=message.flags?.mutts?.rollCard
  if(!roll?.taskRoll || typeof roll.outcome==='boolean' || roll.criticalChoiceRequired&&!roll.criticalChoice ||
    roll.delay&&!roll.delay.released || mode()!=='Guided')return
  const combat=recordedTaskCombat(message)
  if(!combat || combat.scene.id===globalThis.canvas?.scene?.id && combat===globalThis.game.combat)return
  return settleTask(message,true,version,combat)
}

const settling=new WeakSet()
async function settleTask(message, automatic=false, version=generation, encounter) {
  const {game}=globalThis
  const roll=message.flags.mutts.rollCard
  if(!roll?.taskRoll || typeof roll.outcome==='boolean' || roll.eventScope!==eventScope(undefined,encounter))return
  if(automatic ? !game.user.isActiveGM : !message.isAuthor && !game.user.isActiveGM)return
  const scene=reactionScene(encounter)
  const event=await reactionEvent(message,scene,encounter)
  if(!event || event.outcomes)return
  if(automatic){
    if(reactionOptions(message,event,scene,true,encounter).some(r=>!r.unavailable))return
    for(const child of childRolls(message)){
      if(pendingRoll(child) || await localHold(child,new Set([message.id]),encounter))return
    }
    if(generation!==version || !game.user.isActiveGM)return
    if(encounter && (mode()!=='Guided' || recordedTaskCombat(message)!==encounter))return
  }else await requireResponses(message)
  if(roll.eventScope!==eventScope(undefined,encounter) || roll!==message.flags.mutts.rollCard ||
    typeof roll.outcome==='boolean' || settling.has(message) || rollExpired(roll))return
  const linked=linkedRolls(message)
  if(linked.some(row=>row.pending))return
  const result=taskOutcome({...roll,choice:roll.criticalChoice,
    degrees:roll.degrees*(roll.criticalChoice==='double'?2:1)},linked,'all')
  settling.add(message)
  try{
    await message.update({'flags.mutts.rollCard.taskResult':result,'flags.mutts.rollCard.outcome':result.success})
    return true
  }finally{settling.delete(message)}
}
export function reactionControls(message) {
  const host = el('section')
  host.className = 'mutts-response'
  host.dataset.reactionMessage = message.id
  host.dataset.checking = ''
  let revision = 0
  async function update() {
    const current = ++revision
    const scope = (message.flags.mutts.rollCard ?? message.flags.mutts.movement)?.eventScope
    if (scope && scope !== eventScope()) {
      host.replaceChildren()
      delete host.dataset.checking
      delete host.dataset.held
      waiting.delete(message)
      return
    }
    const scene = reactionScene()
    const event = await reactionEvent(message, scene)
    if (current !== revision) return
    const rows = event ? reactionOptions(message, event, scene) : []
    const children=pendingChildren(message)
    let hold = required(rows) || !!children.length
    if(!hold && childRolls(message).length)hold=await localHold(message)
    if (current !== revision) return
    const guided=event && !event.outcomes && message.flags.mutts.rollCard?.taskRoll && mode()==='Guided'
    let reason
    if (!hold && !globalThis.game.user.isGM && globalThis.game.combat?.started && scope === eventScope()) {
      try {
        hold = await displayHold(message)
        const gm=globalThis.game.users.activeGM
        if(guided && hold && gm?.viewedScene && gm.viewedScene!==globalThis.game.combat.scene?.id)
          reason='Awaiting Reaction · GM viewing another Scene'
      } catch {
        hold = true
        if(guided)reason='Awaiting GM connection'
      }
      if (current !== revision) return
    }
    delete host.dataset.checking
    host.toggleAttribute('data-held',hold)
    // Each copy of a Move (chat and popout) has its own live controls.
    const finish=host.parentElement?.querySelector('[data-finish-step]')
    if(finish)finish.disabled=hold
    if (waitingResponse(message) !== hold) {
      waiting.set(message, hold)
      refreshParent(message.id)
    }
    host.replaceChildren()
    if(hold)host.append(el('small',reason??'Awaiting Reaction'))
    else if(guided)host.append(el('small','Awaiting GM resolution'))
    else if(event && !event.outcomes && message.flags.mutts.rollCard?.taskRoll && mode()!=='Guided' &&
      (message.isAuthor || globalThis.game.user.isActiveGM))
      host.append(button('Resolve Roll',()=>settleTask(message)))
  }
  host.addEventListener('mutts-reaction-refresh', update)
  void update()
  return host
}

function refreshParent(id) {
  for (const node of document.querySelectorAll('[data-stamina-award],[data-effect-review]'))
    node.dispatchEvent(new globalThis.Event('mutts-turn-refresh'))
  for (const node of document.querySelectorAll('[data-recipient-message]')) {
    if (node.dataset.recipientMessage === id) node.dispatchEvent(new globalThis.Event('mutts-turn-refresh'))
  }
}

// Chat, turns and movement share one live, non-modal decision. Nested paid
// responses have priority. Closing a roll returns to the unpassed offer.
let active, timer, failedAutomatic, generation=0, launching=false
function schedule(){
  generation++
  globalThis.clearTimeout(timer)
  timer=setTimeout(()=>sync(generation).catch(e=>globalThis.ui.notifications.warn(e.message)),65)
}
function control(r){
  const {user}=globalThis.game
  if(r.automatic)return user.isActiveGM
  const owner=playerOwners(r.actor).find(u=>u.active)
  return owner?owner===user:user.isActiveGM
}
// A connected owner may not see the attacker, another recipient, or the
// Scene. Ask their client which offers it can actually display. Only send
// the chat ID, never the GM's list of participants, capabilities, or names.
const offerId=(message,r)=>stableId(JSON.stringify([message.id,r.doc.uuid,r.entry.id]))
export async function visibleOffers({id},{user}){
  if(!user?.isActiveGM)return []
  const m=globalThis.game.messages.get(id)
  if(!m)return []
  const scene=reactionScene()
  const event=await reactionEvent(m,scene)
  if(!event)return []
  const available=reactionOptions(m,event,scene).filter(r=>!r.unavailable&&!r.automatic&&control(r))
  return Promise.all(available.map(r=>offerId(m,r)))
}
export async function controlledResponses(message,rows){
  const {user}=globalThis.game
  if(!user.isActiveGM)return rows.filter(control)
  const checks=new Map()
  async function needsGM(r){
    if(control(r))return true
    const owner=playerOwners(r.actor).find(u=>u.active)
    if(!owner||message.blind||message.whisper?.length&&!message.whisper.includes(owner.id)&&message.author?.id!==owner.id)return true
    if(owner.viewedScene&&message.speaker?.scene&&owner.viewedScene!==message.speaker.scene)return true
    if(!checks.has(owner))checks.set(owner,owner.query(visibilityQuery,{id:message.id},{timeout:3000}).catch(()=>[]))
    const visible=await checks.get(owner)
    return !Array.isArray(visible)||!visible.includes(await offerId(message,r))
  }
  const decisions=await Promise.all(rows.map(needsGM))
  return rows.filter((_,i)=>decisions[i])
}
async function sync(version){
  if(launching||!globalThis.game?.ready)return
  const {game}=globalThis
  if(game.user.isActiveGM && (game.combat?.started || game.combats?.some?.(c=>c.started && c.active!==false))){
    const here=game.combat?.started && game.combat.scene?.id===globalThis.canvas?.scene?.id
    for(const message of game.messages){
      if(version!==generation)return
      const roll=message.flags?.mutts?.rollCard
      if(roll?.taskRoll && typeof roll.outcome!=='boolean' && await settleRemoteTask(message,version))return
      if(here && roll?.declaredTargets?.length)await settleDeparted(message,game.combat,localHold)
    }
  }
  const scene=game.combat?.started?reactionScene():[]
  const events=game.combat?.started?await recentEvents():[]
  if(version!==generation)return
  let next
  for(const [id,event] of events){
    const message=game.messages.get(id)
    if(!message)continue
    const all=reactionOptions(message,event,scene).filter(r=>!r.unavailable)
    if(!all.length && !event.outcomes && message.flags.mutts.rollCard?.taskRoll &&
      game.user.isActiveGM && game.combat.scene?.id===globalThis.canvas?.scene?.id){
      if(await settleTask(message,true,version) || version!==generation)return
    }
    const mandatory=all.some(r=>r.automatic)
    const rows=await controlledResponses(message,all.filter(r=>r.automatic===mandatory))
    if(version!==generation)return
    if(!rows.length)continue
    next={id,event,rows,message,mandatory}
    break
  }
  const signature=next&&JSON.stringify([next.id,next.event,next.rows.map(r=>[r.doc.uuid,r.entry.id,r.label,r.card.value,r.cost,r.omissions,r.requiresStuntIgnore,playerOwners(r.actor).some(u=>u.active),r.targets.map(t=>t.token)])])
  if(active?.dialog.open && active.signature===signature)return
  if(active?.dialog.dataset.committing)return schedule()
  active?.dialog.close()
  active=undefined
  if(!next){failedAutomatic=undefined;return}
  const {message,event,rows,mandatory}=next
  async function start(r){
    if(launching||generation!==version && active?.signature!==signature)return
    launching=true
    active?.dialog.close()
    try{
      const dialog=await launch(message,event,r)
      if(dialog?.open){
        active={signature,dialog}
        dialog.addEventListener('close',schedule,{once:true})
      }
    }finally{launching=false;schedule()}
  }
  if(mandatory&&rows.length===1&&failedAutomatic!==signature){
    try{await start(rows[0]);failedAutomatic=undefined}
    catch(e){failedAutomatic=signature;throw e}
    return
  }
  const stage=event.outcomes?'After Resolution':'Before Resolution'
  const dialog=sheetDialog('Reactions',stage)
  dialog.classList.add('mutts-reaction-dialog')
  dialog.querySelector('.heading button').remove()
  dialog.addEventListener('cancel',e=>e.preventDefault())
  const summary=el('div'), card=message.flags.mutts.rollCard
  summary.className='mutts-response-summary'
  if(card)summary.append(el('strong',card.name))
  summary.append(el('small',card?event.label.replace(' · '+card.name,''):event.label))
  if(mandatory)summary.append(el('strong',rows.length>1?'Choose Automatic Reaction Order':'Review Automatic Reaction'))
  dialog.append(summary)
  const pass=async actors=>{
    if(active?.dialog!==dialog)return
    dialog.inert=true
    try{await passFor(actors,message,message.id+'/'+stage,rows)}
    finally{dialog.inert=false;schedule()}
  }
  for(const actor of new Set(rows.map(r=>r.actor))){
    const section=el('section'),head=el('div')
    head.className='prompt-row'
    const owners=playerOwners(actor)
    const proxy=game.user.isGM&&owners.length&&!mandatory
    const status=owners.some(u=>u.active)?' · GM Review':' · Disconnected'
    head.append(el('strong',actor.name+(proxy?status:'')))
    head.append(mandatory?el('small','Automatic'):button(proxy?'Pass for '+actor.name:'Pass',()=>pass([actor])))
    section.append(head)
    for(const r of rows.filter(r=>r.actor===actor)){
      const line=el('div'),info=el('div'),total=el('div')
      line.className='mutts-reaction-line'
      info.append(el('strong',(r.doc.actor?r.label+' · ':'')+r.entry.name),el('small',[r.cost||'0 AP',r.requiresStuntIgnore?'Requires Stunt Ignore':!!r.omissions.length&&'Requires Ignore',reactionHints(r.entry)].filter(Boolean).join(' · ')))
      total.append(el('strong',String(r.card.value)),el('small','Skill Total'))
      const use=button('',()=>start(r))
      use.title='Roll · '+r.entry.name
      use.setAttribute('aria-label',use.title)
      use.className='mutts-response-roll primary'
      use.innerHTML=icon('die')
      line.append(info,total,use)
      section.append(line)
    }
    dialog.append(section)
  }
  const actors=passableActors(rows)
  if(actors.length>1){
    const footer=el('footer')
    footer.className='actions'
    footer.append(button('Pass All',()=>pass(actors)))
    dialog.append(footer)
  }
  active={signature,dialog:showPanel(dialog)}
  // On a slow reconnect the ready hook can precede scene and sheet
  // initialization. The visible offer is the last reliable handoff signal.
  if(!mandatory)notifyReactionOwner()
  dialog.addEventListener('close',schedule,{once:true})
}
function notifyReactionOwner(){
  const {game}=globalThis
  if(!game.user.isGM && game.users.activeGM)
    void game.users.activeGM.query(readyQuery,{}).catch(()=>{})
}
async function resume(){
  const {game}=globalThis
  if(!game.combat?.started){if(game.user.isActiveGM)schedule();return}
  // userConnected can arrive well before the owner's scene and queries
  // are ready. Send no private message or token data to request a recheck.
  notifyReactionOwner()
  for(const m of Array.from(game.messages).reverse()){
    const {movement,rollCard:roll}=m.flags?.mutts??{}
    if(!m.visible||!m.isContentVisible||(movement??roll)?.eventScope!==eventScope()||pendingChildren(m).length)continue
    if(!(movement?.pending&&!movement.effect||roll?.triggerMessage&&!rollExpired(roll)&&(!roll.delay||roll.delay.released)&&pendingRoll(m)))continue
    if(m.isAuthor||game.user.isActiveGM&&!m.author?.active){await openCardPrompt(m);break}
  }
  schedule()
}
export function registerResponses() {
  const { Hooks } = globalThis
  Hooks.once('init', () => {
    globalThis.CONFIG.queries[visibilityQuery]=visibleOffers
    globalThis.CONFIG.queries[readyQuery]=(_data,{user})=>{
      if(user?.active && !user.isGM && globalThis.game.user.isActiveGM)schedule()
      return true
    }
    globalThis.CONFIG.queries[query] = async ({ id }, { user }) => {
      const message = globalThis.game.messages.get(id)
      if (
        !user ||
        !message ||
        (message.whisper?.length && !user.isGM && !message.whisper.includes(user.id) && message.author?.id !== user.id)
      )
        return true
      const roll=message.flags?.mutts?.rollCard
      if(roll?.taskRoll && roll.eventScope!==eventScope()){
        const combat=recordedTaskCombat(message)
        return !combat || localHold(message,new Set(),combat)
      }
      return localHold(message)
    }
  })
  Hooks.once('init', () =>
    globalThis.game.settings.register('mutts', 'reactionMode', {
      name: 'Reactions',
      scope: 'world',
      config: true,
      type: String,
      default: 'Guided',
      ...reactionSetting,
      onChange: () => {
        refresh()
        for(const node of document.querySelectorAll('[data-recipient-message]'))
          node.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
        globalThis.ui.combat?.render()
      },
    }),
  )
  Hooks.on('renderCombatTracker', (_app, root) => {
    trackerSettings(root?.querySelector?.('.combat-tracker-header'))
  })
  for(const hook of ['ready','canvasReady'])Hooks.on(hook,resume)
  function refresh() {
    schedule()
    for (const node of document.querySelectorAll('[data-reaction-message]'))
      node.dispatchEvent(new globalThis.Event('mutts-reaction-refresh'))
  }
  Hooks.on('preDeleteChatMessage',message=>{
    const {movement,rollCard:roll}=message.flags?.mutts??{}
    if((movement??roll)?.eventScope!==eventScope() || roll && rollExpired(roll))return
    if(movement?.pending || roll && (roll.triggerMessage || roll.eventTags) && pendingRoll(message) ||
      pendingChildren(message).length){
      globalThis.ui.notifications.warn('Resolve the pending event first.')
      return false
    }
  })
  for (const hook of ['createChatMessage', 'updateChatMessage', 'deleteChatMessage'])
    Hooks.on(hook, (m) => {
      const roll = m.flags?.mutts?.rollCard
      if (!roll && !m.flags?.mutts?.movement) return
      rendering.delete(m)
      if (roll?.triggerMessage) rendering.delete(globalThis.game.messages.get(roll.triggerMessage))
      refresh()
      if (!roll?.triggerMessage) return
      if (roll.interpose && (!roll.delay||roll.delay.released) && hook !== 'deleteChatMessage' && (!roll.funding||roll.costReceipt) && (!roll.criticalChoiceRequired||roll.criticalChoice)) void applyInterpose(m, roll)
      refreshParent(roll.triggerMessage)
    })
  for (const hook of ['createCombatant','deleteCombatant','updateUser', 'updateCombat', 'sightRefresh', 'updateToken','createToken','deleteToken','updateActor','updateItem','createItem','deleteItem','createActiveEffect','updateActiveEffect','deleteActiveEffect','userConnected','deleteCombat']) Hooks.on(hook, refresh)
}

// Non-Skill occurrences have no D100. Only a real step or a turn effect can
// use this path. Changes to a zone's projected Banes/Boons never call it.
export async function offerOccurrence(token, details, label, publish) {
  if (!token) return
  const movement = { ...details, token: token.uuid, pending: true, eventScope: eventScope() }
  const probe = {
    visible: true,
    isContentVisible: true,
    id: globalThis.foundry.utils.randomID(),
    flags: { mutts: { movement } },
  }
  const scene = reactionScene()
  const event = await reactionEvent(probe, scene)
  // A player cannot inspect an enemy sheet. Publish the pending occurrence
  // for the GM even when this client has no eligible owned Skills.
  if (globalThis.game.user.isGM && event && !reactionOptions(probe, event, scene).length) {
    if (!movement.effect) return
    const after = [true, false].some((success) => {
      const r = event.recipients
      return reactionOptions(probe, { ...event, outcomes: { success: success ? r : [], failure: success ? [] : r } }, scene)
        .length
    })
    if (!after) return
  }
  const data = globalThis.ChatMessage.applyMode(
    {
      speaker: globalThis.ChatMessage.getSpeaker({ token }),
      content: el('p', label).outerHTML,
      flags: probe.flags,
    },
    token.hidden ? 'gm' : undefined,
  )
  if(publish)return publish(data,probe.id)
  // Two copies of the same turn review cannot post separate triggers.
  const id=details.eventKey
  return id ? globalThis.ChatMessage.create({...data,_id:id},{keepId:true}) : globalThis.ChatMessage.create(data)
}

// SRD 44 · Oppose/Defend must finish successfully, even on deferred rolls.
// Zero is a success except when the receipt records a Critical Failure.
export function interposeTargets(child,roll) {
  if(pendingRoll(child))return []
  const targets=new Set()
  for(const row of Object.values(child.flags.mutts.history??{})){
    const effect=roll.effects?.[effectIndex(child.id,row.key,roll)]
    if(row.effectOutcome!=='success'||effect?.action!=='degrees'||!['Defend','Oppose'].includes(effect.tagName??effect.label))continue
    for(const id of row.selectionIds??[]){
      const target=roll.linkTargets?.[id]
      if(target)targets.add(target)
    }
  }
  return [...targets]
}

async function applyInterpose(child, roll) {
  const targets=interposeTargets(child,roll)
  if(!targets.length)return
  const { game } = globalThis
  const parent = game.messages.get(roll.triggerMessage)
  if (
    !parent?.isContentVisible ||
    !child.isContentVisible ||
    !(game.users.activeGM ? game.user.isActiveGM : parent.isAuthor)
  )
    return
  const roller = globalThis.fromUuidSync(roll.roller)
  // Interpose binds to the guard's original token. A deletion cannot give
  // the hit back to the victim or move it to a different linked token.
  const uuid = roll.interposeToken ?? reactionToken(roller,await reactionEvent(parent))?.uuid
  const token = uuid && globalThis.fromUuidSync(uuid)
  const owner = roller?.actor ?? roller ?? game.actors?.get(child.speaker?.actor)
  if (
    !uuid ||
    !child.author ||
    !owner?.testUserPermission(child.author, 'OWNER') ||
    (token && tokenDoc(token)?.uuid !== roll.roller) ||
    !roll.eventTags?.includes('x:interpose') ||
    !roll.eventTags.some((k) => k === 'defend' || k === 'oppose') ||
    rollExpired(roll) ||
    rollExpired(parent.flags.mutts.rollCard) ||
    roll.interpose !== (await selectionId(parent, uuid))
  )
    return
  const flags = parent.flags.mutts
  if (!flags.rollCard || !flags.selectedRecipients || flags.redirects?.[child.id]) return
  const resolved=id=>Object.values(flags.history??{}).some(h=>h.selectionIds?.includes(id))
  if(resolved(roll.interpose))return
  const changed = {}
  for (const [id, selected] of Object.entries(flags.selectedRecipients)) {
    if (!selected || (!targets.includes('all') && !targets.includes(id))) continue
    if(id===roll.interpose||resolved(id))continue
    changed[id] = false
  }
  if (Object.keys(changed).length) {
    const from=Object.keys(changed)
    const to=roll.interpose
    const update={'flags.mutts.selectedRecipients':{...changed,[to]:true},
      ['flags.mutts.redirects.'+child.id]:{from,to}}
    // Interpose inherits the original combat scope even when the guard left
    // between the roll and Record Opposition. Settle absence at resolution.
    if(flags.rollCard.eventScope && flags.rollCard.eventScope!=='table')
      update['flags.mutts.rollCard.combatMembers']=[...new Set([...(flags.rollCard.combatMembers??[]),to])]
    if(flags.rollCard.triggerMessage && flags.rollCard.linkTargets)
      Object.assign(update,await interposeLinks(parent,from,uuid))
    await bindRedirectedRemovals(parent,roller,from,to,update)
    if(parent.flags.mutts.redirects?.[child.id]||resolved(to)||from.some(id=>resolved(id)||!parent.flags.mutts.selectedRecipients[id]))return
    await parent.update(update)
  }
}

// Only the GM compares condition identities. Picks are hashed independently
// for every recipient. A miss is a failed effect, never a new declaration.
export async function bindRedirectedRemovals(parent,guard,from,to,update,scope=currentScope){
  const {rollCard:card,removals,selectedRecipients}=parent.flags.mutts
  if(!card.removals)return
  for(const [i,effect] of card.effects.entries()){
    if(effect.action!=='remove')continue
    const picks=id=>card.removals[id]?.[i]??removals?.[id]?.[i]??[]
    const next=new Set(selectedRecipients[to]?picks(to):[])
    const available=guard ? removalOptions(guard,effect,scope)??[] : []
    const keys=available.map(groupKey)
    for(const id of from){
      const original=await Promise.all(keys.map(k=>removalId(parent,id,k)))
      for(const pick of picks(id)){
        const index=original.indexOf(pick)
        if(index!==-1)next.add(await removalId(parent,to,keys[index]))
        else{
          next.add(pick)
          const key=parent.id+'_'+i+'_'+pick
          update['flags.mutts.history.'+await stableId(key+'missing')]={key,selectionIds:[to],
            label:'Failed',effectOutcome:'failure',details:'Failed · Selected condition unavailable'}
        }
      }
    }
    update['flags.mutts.rollCard.removals.'+to+'.'+i]=[...next]
  }
}
