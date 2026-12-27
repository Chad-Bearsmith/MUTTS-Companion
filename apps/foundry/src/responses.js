import {openCardPrompt} from './card-prompt.js'
import {trackerSettings} from './combat-settings.js'
// SRD · Reaction Skills. Use the visible scene and the same inspected Skill
// and payment dialog as the sheet. Never enumerate a non-owned sheet.
import { relevantEvent } from '@mutts/core/library/reactions'
import { targeting } from '@mutts/core/library/targeting'
import { isSharedSkill } from '@mutts/core/library/shared-skills'
import { sceneRecipients } from './scene-recipients.js'
import { linkedRolls, pendingRoll, childRolls, pendingChildren, eligibleEvent, reactionEvent, eventScope, recentEvents } from './reaction-events.js'
import { readItem } from './exchange.ts'
import { hasRule } from './declarations.js'
import { actionPointTerms, canFund } from './payment.js'
import { tokenDoc } from './zone-position.js'
import { stableId, selectionId } from './card-history.js'
import { rollExpired } from './roll-status.js'
import { icon } from './icons.js'
import { currentScope, checkCosts } from './play.js'
import { entryCard } from './sheet-model.js'
import { rollDialog } from './roll.js'
import { availability } from './skill-controls.js'
import { tokenFor, tokenSide, zoneOf } from './zone-position.js'
import { button, el, sheetDialog, showPanel, isCarouselPortrait } from './controls.js'

const waiting = new WeakMap()
export const waitingResponse = (message) => Boolean(waiting.get(message))
const mode = () => globalThis.game.settings.get('mutts', 'reactionMode')

function options(message, event, scene) {
  const facts = scene.map(({ token, doc }) => {
    const t = globalThis.fromUuidSync(token)
    return { key: token, zone: zoneOf(t), side: tokenSide(t), state: doc.isOwner ? currentScope(doc).state : undefined }
  })
  const result = []
  for (const { doc, token, label } of scene) {
    if (!doc.isOwner) continue
    const actor = doc.actor ?? doc
    const { record, state } = currentScope(doc)
    if (state.recoveryLocked) continue
    const items = Array.from(actor.items ?? []).filter((i) => i.type === 'skill' && i.system.portable)
    const entries = items.map((i) => readItem(i).entry)
    const children = doc.actor ? (readItem(doc).entry.entity?.skills ?? []) : []
    const skills = doc.actor
      ? [...children, ...entries.filter((s) => isSharedSkill(s))]
      : entries.filter((s) => !hasRule(s, 'unique.shared-only'))
    for (const entry of skills) {
      if (entry.function !== 'Reaction' || !eligibleEvent(message, event, doc, entry)) continue
      if (state.defeated && !(hasRule(entry, 'restriction.automatic') && hasRule(entry, 'unique.innate'))) continue
      const rules = targeting(
        entry,
        facts.find((r) => r.key === token),
        facts,
        false,
        relevantEvent(entry, event),
      )
      const targets = scene.filter((r) => !rules.reasons.get(r.token))
      if (!targets.length) continue
      const card = entryCard(entry, entry.id, { sheet: record.sheet, state, editable: true })
      const status = availability(doc, entry, state)
      const automatic = hasRule(entry, 'restriction.automatic')
      if (mode() === 'Manual' && !automatic) continue
      let unavailable = card.spent || status.expended || (automatic && status.blockers.length > 0)
      let cost = ''
      try {
        const { profile } = card.inspect('ordinary')
        const payment = actionPointTerms(profile)
        if (payment) {
          payment.counter = profile.costs?.find((c) => c.freeUse)?.counter
          cost = payment.innate ? 'Innate' : (payment.amount ?? '?') + ' AP'
          if (globalThis.game.combat?.started && !canFund(doc, { ...profile, payment })) unavailable = true
        }
        checkCosts(
          doc,
          profile.costs?.filter((c) => !c.freeUse && c.kind !== 'ap' && (automatic || c.counterLabel !== 'Charges')),
          entry.id,
        )
      } catch (e) {
        unavailable = true
        cost = e.message
      }
      const inspect = (...args) => {
        const latest =
          doc.actor && children.includes(entry)
            ? readItem(doc).entry.entity?.skills
            : Array.from(actor.items)
                .filter((i) => i.type === 'skill' && i.system.portable)
                .map((i) => readItem(i).entry)
        const skill = latest.find((s) => s.id === entry.id)
        if (!skill || !doc.isOwner) throw new Error('Reaction unavailable.')
        const live = currentScope(doc)
        return entryCard(skill, entry.id, { sheet: live.record.sheet, state: live.state, editable: true }).inspect(
          ...args,
        )
      }
      result.push({
        actor,
        doc,
        label,
        entry,
        automatic,
        unavailable,
        cost,
        card,
        targets,
        inspect,
        markOwner: children.includes(entry) ? doc : actor,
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
const required = (rows) => rows.some((r) => !r.unavailable && (r.automatic || mode() === 'Guided'))
const playerOwners = (actor) =>
  Array.from(globalThis.game.users ?? []).filter((u) => !u.isGM && actor.testUserPermission(u, 'OWNER'))
const rolling = new Set()
const ordering = new Map()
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
    await rollDialog(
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
    )
  } finally {
    rolling.delete(key)
  }
}

// Only the active GM sees every participant. Return a Boolean, never hidden
// token data, names, Skills or the number of unobserved responders.
async function localHold(message,seen=new Set()) {
  if(seen.has(message.id))return false
  seen.add(message.id)
  if (linkedRolls(message).some((l) => l.pending)) return true
  const scene = sceneRecipients()
  const event = await reactionEvent(message, scene)
  if(event && required(options(message,event,scene)))return true
  for(const child of childRolls(message)){
    if(await localHold(child,seen))return true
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
      (roll.funding&&!roll.costReceipt || roll.triggerMessage && pendingRoll(m))){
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
async function passFor(actors, message, key) {
  const other = actors.filter((a) => globalThis.game.user.isGM && playerOwners(a).length)
  if (other.length && !globalThis.confirm('Pass for ' + other.map((a) => a.name).join(', ') + '?')) return
  const scene = sceneRecipients(),
    event = await reactionEvent(message, scene)
  if (!event || key !== message.id + '/' + (event.outcomes ? 'After Resolution' : 'Before Resolution'))
    throw new Error('Review the trigger again.')
  const live = options(message, event, scene)
  for (const actor of actors) {
    const rows = live.filter((r) => r.actor === actor)
    if (!rows.length || rows.some((r) => r.automatic && !r.unavailable))
      throw new Error('Review the pending Reactions.')
  }
  for (const actor of actors) {
    const prev = actor.getFlag('mutts', 'reactionPasses') ?? []
    await actor.setFlag('mutts', 'reactionPasses', [...prev.slice(-99), key])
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
function choose(message, event, rows) {
  const dialog = sheetDialog('Reactions', event.label)
  for (const r of rows) {
    const line = el('div'),
      info = el('div')
    info.className = 'mutts-response-summary'
    line.className = 'prompt-row'
    info.append(
      el('strong', r.label + ' · ' + r.entry.name),
      el(
        'small',
        (r.unavailable ? 'Unavailable · ' : r.automatic ? 'Automatic · ' : 'Optional · ') +
          'Skill Total ' +
          r.card.value +
          ' · ' +
          r.cost +
          ' · ' +
          r.targets.map((t) => t.label).join(', '),
      ),
    )
    const use = button(r.unavailable ? 'Unavailable' : 'Roll', () => {
      if (!eligibleEvent(message, event, r.doc, r.entry)) throw new Error('Review this trigger again.')
      dialog.close()
      return launch(message, event, r)
    })
    if (!r.unavailable) {
      use.title = 'Roll · ' + r.entry.name
      use.setAttribute('aria-label', use.title)
      use.classList.add('mutts-response-roll')
      use.innerHTML = icon('die')
    }
    use.disabled = Boolean(r.unavailable)
    line.append(info, use)
    dialog.append(line)
  }
  const passable = passableActors(rows)
  if (passable.length) {
    const key = message.id + '/' + (event.outcomes ? 'After Resolution' : 'Before Resolution')
    const decline = async (actors) => {
      if (await passFor(actors, message, key)) dialog.close()
    }
    if (passable.length > 1) dialog.append(button('Pass All', () => decline(passable)))
    for (const actor of passable) dialog.append(button('Pass · ' + actor.name, () => decline([actor])))
  }
  showPanel(dialog)
  return dialog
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
      waiting.delete(message)
      return
    }
    const scene = sceneRecipients()
    const event = await reactionEvent(message, scene)
    if (current !== revision) return
    const stage = event?.outcomes ? 'After Resolution' : 'Before Resolution'
    const key = message.id + '/' + stage
    const rows = event ? options(message, event, scene) : []
    const mandatory = rows.some((r) => r.automatic && !r.unavailable)
    const children=pendingChildren(message)
    let hold = required(rows) || !!children.length
    if(!hold && childRolls(message).length)hold=await localHold(message)
    if (current !== revision) return
    if (!hold && !globalThis.game.user.isGM && globalThis.game.combat?.started && scope === eventScope()) {
      try {
        hold = await displayHold(message)
      } catch {
        hold = true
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
    if(children.length){
      for(const child of children)host.append(button('Resolve · '+child.flags.mutts.rollCard.name,()=>openCardPrompt(child)))
      return
    }
    if (!rows.length) {
      if (hold) host.append(el('small', 'Awaiting Reaction'))
      return
    }
    const line = el('div')
    line.className = 'prompt-row'
    line.append(
      button((mandatory ? 'Automatic Reaction' : 'React') + ' · ' + rows.length, () => choose(message, event, rows)),
    )
    // A GM may control several combatants. Passing for one must not
    // silently pass for every other responder on the same client.
    const actors = new Set(rows.map((r) => r.actor))
    const passable = passableActors(rows)
    if (passable.length > 1)
      line.append(
        button('Pass All', async () => {
          await passFor(passable, message, key)
          await update()
        }),
      )
    for (const actor of passable) {
      line.append(
        button(actors.size === 1 ? 'Pass' : 'Pass · ' + actor.name, async () => {
          await passFor([actor], message, key)
          await update()
        }),
      )
    }
    host.append(el('small', stage), line)
    if (hold && globalThis.game.user.isGM) {
      const names = [...actors]
        .filter((a) => required(rows.filter((r) => r.actor === a)))
        .map((a) => {
          const owners = playerOwners(a)
          return a.name + (owners.length && !owners.some((u) => u.active) ? ' (Disconnected)' : '')
        })
      if (names.length) host.append(el('small', 'Awaiting · ' + names.join(', ')))
    }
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

// Sheet and tracker shortcuts use the same trigger eligibility and roll
// dialog as chat. Resolve events on demand, including cards scrolled away.
export function responseShortcut(roller) {
  return button('Reactions', async () => {
    const scene = sceneRecipients()
    const events = await recentEvents()
    const dialog = sheetDialog('Reactions', roller?.name ?? 'Combat')
    let count = 0
    for(const m of globalThis.game.messages??[]){
      const {movement,rollCard:roll}=m.flags?.mutts??{}
      if(!m.visible || !m.isContentVisible || (movement??roll)?.eventScope!==eventScope())continue
      const pending=movement?.pending&&!movement.effect || roll?.triggerMessage&&!rollExpired(roll)&&(!roll.delay || roll.delay.released)&&pendingRoll(m)
      if(!pending || pendingChildren(m).length)continue
      const doc=globalThis.fromUuidSync(roll?.roller??movement.token)
      if(roller && roller.uuid!==doc?.uuid && roller.uuid!==doc?.actor?.uuid)continue
      if(!globalThis.game.user.isGM&&!m.isAuthor&&!doc?.isOwner)continue
      count++
      dialog.append(button(roll?'Resolve · '+roll.name:'Complete Move · '+(doc?.name??'Token'),()=>{
        dialog.close()
        return openCardPrompt(m)
      }))
    }
    for (const [id, event] of events) {
      const message = globalThis.game.messages.get(id)
      if (!message) continue
      const rows = options(message, event, scene).filter((r) => !roller || r.doc.uuid === roller.uuid)
      if (!rows.length) continue
      count++
      dialog.append(
        button(event.label + ' · ' + rows.length, () => {
          dialog.close()
          choose(message, event, rows)
        }),
      )
    }
    if (!count) dialog.append(el('p', 'No eligible Reactions.'))
    showPanel(dialog)
  })
}

// Recalculate on chat, roster and ownership changes, including cloned
// Carolingian combatants. Never replace the Zone badge or Initiative.
let badges = new Map(),
  version = 0
export function decorateResponder(li, token, carousel, anchor) {
  const old = li.querySelector(':scope > .mutts-react-badge')
  const data = badges.get(token?.uuid)
  if (!data) {
    old?.remove()
    return
  }
  const label = 'Reactions · ' + data.count
  if (old?.dataset.signature === label + carousel && old.muttsDoc === data.doc) return
  old?.remove()
  const b = responseShortcut(data.doc)
  b.className = 'mutts-react-badge'
  b.title = label
  b.setAttribute('aria-label', label)
  b.dataset.signature = label + carousel
  b.muttsDoc = data.doc // Cloned DOM nodes need their own click listener.
  b.innerHTML = icon('die') + ' ' + data.count
  b.style.cssText =
    'display:flex!important;align-items:center;justify-content:center;gap:3px;flex:none;width:40px!important;height:26px!important;padding:2px!important;background:#efafb3!important;color:#21191a!important;border-radius:5px;' +
    (carousel
      ? 'position:absolute!important;top:5px!important;left:5px!important;z-index:6;margin:0!important;'
      : 'margin:0 4px;')
  if (carousel) li.append(b)
  else li.insertBefore(b, anchor)
}
async function updateBadges() {
  const revision = ++version
  const combat = globalThis.game.combat
  const next = new Map()
  if (combat?.started && combat.round > 1) {
    const scene = sceneRecipients()
    for (const [id, event] of await recentEvents()) {
      const message = globalThis.game.messages.get(id)
      if (!message) continue
      for (const row of options(message, event, scene)) {
        const key = scene.find((r) => r.doc === row.doc)?.token
        if (row.unavailable || !key) continue
        next.set(key, { doc: row.doc, count: (next.get(key)?.count ?? 0) + 1 })
      }
    }
  }
  if (revision !== version) return
  badges = next
  for (const li of document.querySelectorAll(':is(#combat,#combat-popout) li.combatant')) {
    const token = combat?.combatants.get(li.dataset.combatantId || li.dataset.cloneSourceId)?.token
    const carousel = isCarouselPortrait(li)
    const anchor = li.querySelector(':scope > .token-initiative')
    if (anchor || carousel) decorateResponder(li, token, carousel, anchor)
  }
}

// Only live events trigger dice. Reopening a sheet or reloading chat never rolls.
async function automaticResponse(message) {
  const { game } = globalThis
  if (!game.user.isActiveGM || !game.combat?.started || !message) return
  const scene = sceneRecipients()
  const event = await reactionEvent(message, scene)
  if (!event) return
  const queue = options(message, event, scene).filter((r) => r.automatic && !r.unavailable)
  const current = ordering.get(message.id)
  const signature = JSON.stringify(queue.map((r) => [r.doc.uuid, r.entry.id]))
  if (current?.dialog.open && current.signature === signature) return
  current?.dialog.close()
  ordering.delete(message.id)
  if (queue.length === 1) await launch(message, event, queue[0])
  else if (queue.length > 1) {
    const dialog = choose(message, event, queue)
    ordering.set(message.id, { signature, dialog })
    dialog.addEventListener(
      'close',
      () => {
        if (ordering.get(message.id)?.dialog === dialog) ordering.delete(message.id)
      },
      { once: true },
    )
  }
}
export function registerResponses() {
  const { Hooks } = globalThis
  Hooks.once('init', () => {
    globalThis.CONFIG.queries[query] = async ({ id }, { user }) => {
      const message = globalThis.game.messages.get(id)
      if (
        !user ||
        !message ||
        (message.whisper?.length && !user.isGM && !message.whisper.includes(user.id) && message.author?.id !== user.id)
      )
        return true
      return localHold(message)
    }
  })
  Hooks.once('init', () =>
    globalThis.game.settings.register('mutts', 'reactionMode', {
      name: 'Reactions',
      scope: 'world',
      config: true,
      type: String,
      default: 'Assisted',
      choices: { Assisted: 'Assisted', Guided: 'Guided', Manual: 'Manual' },
      onChange: () => { refresh(); globalThis.ui.combat?.render() },
    }),
  )
  Hooks.on('renderCombatTracker', (_app, root) => {
    const combat = _app.viewed ?? globalThis.game.combat
    const header = root?.querySelector?.('.combat-tracker-header')
    const entry = combat?.started && combat.round > 1 && mode() !== 'Manual' ? responseShortcut() : null
    entry?.classList.add('mutts-reactions')
    trackerSettings(header,entry)
  })
  for (const hook of ['ready', 'canvasReady', 'renderCombatTracker']) Hooks.on(hook, () => void updateBadges())
  function refresh() {
    void updateBadges()
    for (const node of document.querySelectorAll('[data-reaction-message]'))
      node.dispatchEvent(new globalThis.Event('mutts-reaction-refresh'))
  }
  Hooks.on('preDeleteChatMessage',message=>{
    const {movement,rollCard:roll}=message.flags?.mutts??{}
    if((movement??roll)?.eventScope!==eventScope())return
    if(movement?.pending || roll && !rollExpired(roll) && (roll.triggerMessage || roll.eventTags) && pendingRoll(message) ||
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
      if (hook !== 'deleteChatMessage') {
        void automaticResponse(m).catch((e) => globalThis.ui.notifications.warn(e.message))
        if (roll?.triggerMessage)
          void automaticResponse(globalThis.game.messages.get(roll.triggerMessage)).catch((e) =>
            globalThis.ui.notifications.warn(e.message),
          )
      }
      if (!roll?.triggerMessage) return
      if (roll.interpose && !roll.delay && hook !== 'deleteChatMessage' && (!roll.funding||roll.costReceipt) && (!roll.criticalChoiceRequired||roll.criticalChoice)) void applyInterpose(m, roll)
      refreshParent(roll.triggerMessage)
    })
  for (const hook of ['updateUser', 'updateCombat', 'updateToken', 'updateActor', 'updateItem']) Hooks.on(hook, refresh)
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
  const scene = sceneRecipients()
  const event = await reactionEvent(probe, scene)
  // A player cannot inspect an enemy sheet. Publish the pending occurrence
  // for the GM even when this client has no eligible owned Skills.
  if (globalThis.game.user.isGM && event && !options(probe, event, scene).length) {
    if (!movement.effect) return
    const after = [true, false].some((success) => {
      const r = event.recipients
      return options(probe, { ...event, outcomes: { success: success ? r : [], failure: success ? [] : r } }, scene)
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

async function applyInterpose(child, roll) {
  const { game } = globalThis
  const parent = game.messages.get(roll.triggerMessage)
  if (
    !parent?.isContentVisible ||
    !child.isContentVisible ||
    !(game.users.activeGM ? game.user.isActiveGM : parent.isAuthor)
  )
    return
  const roller = globalThis.fromUuidSync(roll.roller)
  const token = tokenFor(roller)
  if (
    !token ||
    !child.author ||
    !(roller.actor ?? roller).testUserPermission(child.author, 'OWNER') ||
    !roll.eventTags?.includes('x:interpose') ||
    !roll.eventTags.some((k) => k === 'defend' || k === 'oppose') ||
    rollExpired(roll) ||
    rollExpired(parent.flags.mutts.rollCard) ||
    roll.interpose !== (await selectionId(parent, token.uuid))
  )
    return
  const flags = parent.flags.mutts
  if (!flags.rollCard || !flags.selectedRecipients) return
  const changed = {}
  const targets = Object.values(roll.linkTargets ?? {})
  for (const [id, selected] of Object.entries(flags.selectedRecipients)) {
    if (!selected || (!targets.includes('all') && !targets.includes(id))) continue
    if (Object.values(flags.history ?? {}).some((h) => h.selectionIds?.includes(id))) continue
    changed[id] = false
  }
  if (Object.keys(changed).length) {
    changed[roll.interpose] = true
    await parent.update({ 'flags.mutts.selectedRecipients': changed })
  }
}
