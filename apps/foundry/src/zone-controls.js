import {startPending} from './turns.js'
import {commitReceipt} from './card-receipt.js'
import {openCardPrompt} from './card-prompt.js'
import {offerOccurrence,requireResponses,decorateResponder} from './responses.js'
import {eventScope} from './reaction-events.js'
import { combatZones, movementPlan, independentRules } from '@mutts/core/library/combat-zones'
import { paymentPools } from '@mutts/core/library/skill-payment'
import { el, button, sheetDialog, showDialog, showPanel, field, promptActions, isCarouselPortrait } from './controls.js'
import { at, zoneOf, tokenDoc, relocate, removed, fixed, mapped, placement, tokenFor } from './zone-position.js'
import { currentScope, conditionReduction, storedState } from './play.js'
import { groupsOf } from './effect-panel.js'
import { ruleOf } from './effect-rules.js'
import { documentUpdate } from './cleanup.js'
import { readItem } from './exchange.ts'
import { zoneSetup } from './zone-setup.js'
import { placeIndependent } from './independent-token.js'

// SRD · Movement. A standalone token remains usable outside tracked combat.
function trackedMember(t, doc, combat) {
  if (!combat?.started || combat.active === false || (combat.scene && combat.scene.id !== t.parent.id)) return
  return Array.from(combat.combatants).find(c => doc.documentName === 'Item'
    ? c.actor?.uuid === doc.actor?.uuid
    : c.tokenId === t.id || (t.uuid && c.token?.uuid === t.uuid))
}
function activeCombat() {
  return globalThis.game?.combats?.active ?? globalThis.game?.combat
}
export function movementTurn(t, doc, combat = activeCombat()) {
  const member = trackedMember(t, doc, combat)
  return !member || (combat.round > 1 && member.id === combat.combatant?.id)
}

function plan(t, to, correction, paid=false) {
  const doc = tokenDoc(t),
    from = zoneOf(t)
  if (!doc?.isOwner || removed(doc) || !combatZones.includes(to))
    throw new Error('Review token ownership and deployment.')
  if (correction && !globalThis.game.user.isGM) throw new Error('Only the GM can correct a position.')
  if (!correction && !movementTurn(t,doc)) throw new Error('Wait for this combatant’s turn.')
  if (!from || correction) return { from, end: to, ap: 0, prevented: 0, points: currentScope(doc).state.ap }
  if (fixed(doc)) throw new Error('This Independent cannot move independently.')
  const { state } = currentScope(doc)
  const group = groupsOf(state.effects).find((g) => g.value && ruleOf(g.first) === 'immobile')
  const pools = paymentPools(doc.documentName === 'Item' ? readItem(doc).entry : undefined)
  const payer = doc.actor && (!pools.includes('own') || !state.ap) && pools.includes('parent') ? doc.actor : doc
  const points = currentScope(payer).state
  return {
    ...movementPlan(from, to, 'step', group?.value),
    from,
    group,
    payer,
    points: points.ap,
    blocked: state.defeated || !paid && (points.defeated || !points.ap || !pools.length),
  }
}
export function chargeStep(doc, p, changes, parentChanges) {
  // Immobile changes belong to the mover even when its owner pays the AP.
  const payment = doc === p.payer ? changes : parentChanges
  const data = JSON.parse(payment['system.portable'] ?? p.payer.system.portable)
  storedState(p.payer, data).ap = p.points - 1
  payment['system.portable'] = JSON.stringify(data)
}
function signature(p) {
  return JSON.stringify([p.from, p.end, p.group?.value, p.points, p.payer?.uuid, p.blocked, p.ap])
}
// SRD 42 · Movement and Reaction Skills. The first transaction pays for
// one step. The second consumes its receipt, even if another client resumes.
export function pendingStep(t) {
  return Array.from(globalThis.game.messages ?? []).find(message=>{
    const m=message.flags?.mutts?.movement
    return m?.pending && !m.effect && m.token===t.uuid && m.eventScope===eventScope()
  })
}
function stepChange(doc,p){
  return p.prevented ? conditionReduction(doc,p.group,p.prevented,true) : {changes:{},operations:[]}
}
function outcome(t,p){
  return t.name+' · Move · Zone '+p.from+' → '+p.end+(p.prevented?' · Prevented by Immobile':'')+' · 1 AP'
}
function resumePlan(t,step){
  if(!t || zoneOf(t)!==step.from || !t.parent.tokens.has(t.id))return
  try {
    const p=plan(t,step.to,false,step.paid)
    if(!p.blocked)return p
  } catch { /* The token, its owner or the turn changed. The GM records the actual result. */ }
}
function stepControls(message,content,previous){
  const step=message.flags.mutts.movement
  if(!step?.pending || step.effect || step.eventScope!==eventScope())return
  const t=globalThis.fromUuidSync(step.token),doc=tokenDoc(t)
  const gm=globalThis.game.user.isGM
  if(!gm && (!doc?.isOwner || !message.isAuthor))return previous?.remove()
  const row=el('fieldset')
  row.dataset.resolutionPending=''
  row.dataset.finishStep=message.id
  row.disabled=!!content.querySelector('[data-reaction-message]:is([data-held],[data-checking])')
  const review=resumePlan(t,step)
  const mode=review ? (review.prevented?'prevented':'ready') : gm?'adjudicate':'waiting'
  if(previous?.dataset.stepMode===mode)return
  row.dataset.stepMode=mode
  async function finish(ruling){
    await requireResponses(message)
    const current=()=>message.flags.mutts.movement?.pending && step.eventScope===eventScope()
    if(!current())throw new Error('This Move has already finished.')
    if(typeof ruling==='boolean'){
      if(!globalThis.game.user.isGM || resumePlan(t,step))throw new Error('Review the current Move.')
      return message.update({'flags.mutts.movement.pending':false,'flags.mutts.movement.success':ruling,
        'flags.mutts.movement.adjudicated':true,content:el('p','Move · '+(ruling?'Success':'Failure')+' · Resolved at the table').outerHTML})
    }
    await commitReceipt(doc,message.id+'_step','Complete Move',()=>{
      const p=resumePlan(t,step)
      if(!current()||!p||pendingStep(t)?.id!==message.id)throw new Error('Review the current Move.')
      const {changes,operations}=stepChange(doc,p)
      const parent={}
      if(!step.paid)chargeStep(doc,p,changes,parent)
      if(!p.prevented){
        const point=step.point && at(t,step.point).includes(p.end) ? step.point : undefined
        relocate(doc,p.end,changes,operations,point,t,parent)
      } else if(Object.keys(parent).length)operations.push(documentUpdate(p.payer,parent))
      operations.push(documentUpdate(message,{content:el('p',outcome(t,p)).outerHTML,
        'flags.mutts.movement.pending':false,'flags.mutts.movement.success':!p.prevented,
        'flags.mutts.movement.end':p.end}))
      return {changes,operations}
    })
  }
  if(review){
    if(review.prevented)row.append(el('small','1 Zone of movement prevented by Immobile'))
    row.append(button('Complete Move',()=>finish()))
  }else{
    row.append(el('small','The mover changed or is unavailable. Awaiting GM Choice.'))
    if(gm)row.append(button('Record Success',()=>finish(true)),button('Record Failure',()=>finish(false)))
  }
  if(previous)previous.replaceWith(row)
  else content.append(row)
}
// Both chat and the floating panel render the same paid receipt. Replace only
// its action row, keeping focus, scroll and the active Reaction intact.
function refreshSteps(){
  for(const row of document.querySelectorAll('[data-finish-step]')){
    const message=globalThis.game.messages.get(row.dataset.finishStep)
    const step=message?.flags?.mutts?.movement
    if(!step?.pending || step.eventScope!==eventScope()){row.remove();continue}
    stepControls(message,row.parentElement,row)
  }
}
const declaring=new Set()
function movePrompt(t, to, point, choices = combatZones) {
  const doc = tokenDoc(t)
  const combat = activeCombat()
  const prior=Array.from(document.querySelectorAll('dialog[open][data-move-token]')).find(d=>d.dataset.moveToken===t.uuid)
  if(prior){prior.focus();return}
  const caption = trackedMember(t, doc, combat) ? t.name + ' · Round ' + combat.round : t.name
  const dialog = sheetDialog(zoneOf(t) ? 'Move' : 'Set Combat Zone', caption),
    box = el('div'),
    grid = el('div'),
    preview = el('div')
  box.className = 'zr'
  grid.className = 'zp-grid'
  preview.className = 'box'
  dialog.append(box)
  if (point && choices.length !== 1)
    box.append(el('small', 'Position is ambiguous. Choose the destination Combat Zone.'))
  const heading=el('div'),current=el('small')
  heading.className='pair'
  heading.append(el('b','Destination'),current)
  box.append(heading,grid, preview)
  const gm = globalThis.game.user.isGM && zoneOf(t) ? field(box, 'GM Correction', false, 'checkbox') : null
  let expected
  const confirm = button('Move', async () => {
    const correction = gm?.checked
    const p = plan(t, to, correction)
    if (
      !t.parent.tokens.has(t.id) ||
      !doc.isOwner ||
      p.blocked ||
      signature(p) !== expected ||
      (point && at(t, point).length && !at(t, point).includes(to))
    )
      throw new Error('Position or costs changed. Review the move again.')
    if(pendingStep(t)||declaring.has(t.uuid))throw new Error('Complete the pending Move first.')
    declaring.add(t.uuid)
    try {
      if(p.ap){
        const member=trackedMember(t,doc,combat)
        if(member && await startPending(combat,member,combat.round))return
        const label=t.name+' · Move · Zone '+p.from+' → '+to+' · 1 AP paid'
        const occurrence=await offerOccurrence(t,{from:p.from,to,end:p.end,point,paid:true},label,async (data,id)=>{
          await commitReceipt(p.payer,id+'_stepAP','Move · 1 AP',()=>{
            const live=plan(t,to,false)
            if(live.blocked||signature(live)!==expected||pendingStep(t))throw new Error('Review movement again.')
            const changes={}
            chargeStep(live.payer,live,changes,{})
            return {changes,operations:[{action:'create',documentName:'ChatMessage',keepId:true,data:[{...data,_id:id}]}]}
          })
          return globalThis.game.messages.get(id)
        })
        if(occurrence){
          // Keep the same draggable window and locked destination. The card
          // supplies the live controls and can reopen it after a reload.
          if(dialog.open){
            current.textContent='From Zone '+p.from
            grid.querySelectorAll('button').forEach(b=>{b.disabled=true})
            gm?.parentElement.remove()
            box.querySelector('.total')?.remove()
            dialog.querySelector('footer')?.remove()
            await openCardPrompt(occurrence,true,undefined,dialog)
          }
          return
        }
      }
      const {changes,operations}=stepChange(doc,p)
      const parentChanges={}
      if(p.ap){
        chargeStep(doc,p,changes,parentChanges)
        const message=globalThis.ChatMessage.applyMode({
          speaker:globalThis.ChatMessage.getSpeaker({token:t}),content:el('p',outcome(t,p)).outerHTML,
          flags:{mutts:{movement:{eventScope:eventScope(),token:t.uuid,from:p.from,to,end:p.end,success:!p.prevented}}}
        },t.hidden?'gm':undefined)
        operations.push({action:'create',documentName:'ChatMessage',data:[message]})
      }
      if (!p.prevented) relocate(doc,p.end,changes,operations,point,t,parentChanges)
      else if(Object.keys(parentChanges).length)operations.push(documentUpdate(p.payer,parentChanges))
      if(Object.keys(changes).length)operations.push(documentUpdate(doc,changes))
      await globalThis.foundry.documents.modifyBatch(operations)
      dialog.close()
    } finally {declaring.delete(t.uuid)}
  })
  function render() {
    const from = zoneOf(t)
    current.textContent=from?'Current Zone '+from:''
    confirm.textContent=gm?.checked || !from ? 'Set Zone' : 'Move'
    grid.replaceChildren()
    box.querySelector('.total')?.remove()
    preview.replaceChildren()
    confirm.disabled = true
    for (const n of combatZones) {
      const b = button(String(n), () => {
        to = n
        render()
      })
      b.className = n === from ? 'curr' : n === to ? 'dest' : ''
      b.disabled = !choices.includes(n) || n === from || (!!from && !gm?.checked && Math.abs(n - from) !== 1)
      grid.append(b)
    }
    if (!to || to === from || !choices.includes(to)) return preview.append(el('small', 'Choose a destination.'))
    try {
      const p = plan(t, to, gm?.checked)
      expected = signature(p)
      const row = (name, value) => {
        const line = el('div')
        line.className = 'pair'
        line.append(el('span', name), el('strong', value))
        preview.append(line)
      }
      if (p.prevented) {
        row('Immobile', p.group.value + ' → ' + (p.group.value - p.prevented))
        preview.append(el('small','1 Zone of movement prevented'))
      }
      row('Combat Zone', (from ? from + ' → ' : '') + p.end)
      if (p.points!=null) {
        row('Action Points', p.blocked ? 'Insufficient' : p.points + ' → ' + (p.points - p.ap))
        const cost = preview.lastElementChild
        cost.classList.add('total')
        preview.after(cost)
      }
      confirm.disabled = !!p.blocked
    } catch (e) {
      preview.append(el('small', e.message))
    }
  }
  if (gm) gm.onchange = render
  dialog.append(promptActions(dialog, confirm))
  render()
  dialog.dataset.moveToken=t.uuid
  showPanel(dialog)
}
export function handleDrag(t, point, options) {
  if (!point || options?.muttsRelocate || !mapped(t.parent) || !tokenDoc(t) || t.actor?.type === 'environment')
    return
  const matches = at(t, point),
    from = zoneOf(t)
  if (matches.length === 1 && matches[0] === from) return
  // Gaps are ordinary scene space. A single match on re-entry sets the
  // position without a Move, AP debit or Reaction. Overlaps still need a choice.
  if (!matches.length || (!from && matches.length===1)) return
  const active=pendingStep(t)
  if(active){void openCardPrompt(active);return false}
  if (!globalThis.game.user.isGM && !tokenDoc(t).isOwner) return false
  const possible = matches
  movePrompt(t, possible.length === 1 ? possible[0] : undefined, { x: point.x, y: point.y }, possible)
  return false
}
function summonActions(container, t) {
  const doc = tokenDoc(t),
    combat = globalThis.game.combat,
    prior = placement(doc)
  if (!prior || !doc?.isOwner || doc.actor || combat.combatant?.actor?.uuid !== doc.uuid || combat.round < 2)
    return
  for (const item of doc.items) {
    if (item.type !== 'skill' || !item.system.portable) continue
    const entry = readItem(item).entry
    if (entry.function !== 'Independent' || !independentRules(entry).summon) continue
    const absent = removed(item)
    container.append(
      button((absent ? 'Deploy ' : 'Remove ') + item.name, async () => {
        if (combat.combatant?.actor?.uuid !== doc.uuid || removed(item) !== absent)
          throw new Error('Review the active turn.')
        const token = tokenFor(item)
        if (absent) {
          const n = zoneOf(t)
          if (independentRules(entry).detached) {
            const dialog = sheetDialog('Deploy', item.name),
              pad = el('div')
            pad.className = 'zp-grid'
            dialog.append(pad)
            for (const z of combatZones)
              pad.append(
                button(String(z), async () => {
                  await placeIndependent(item, globalThis.canvas, t, z)
                  dialog.close()
                }),
              )
            showDialog(dialog)
          } else await placeIndependent(item, globalThis.canvas, t, n)
        } else {
          const operations = [
            documentUpdate(doc, { ['flags.mutts.placements.' + combat.id + '.children.' + entry.id]: null }),
          ]
          if (token) operations.push(documentUpdate(token, { hidden: true, 'flags.mutts.removed': true }))
          await globalThis.foundry.documents.modifyBatch(operations)
        }
        container.remove()
      }),
    )
  }
}
function picker(t, b) {
  document.getElementById('mutts-zone-picker')?.remove()
  const r = b.getBoundingClientRect(),
    pop = el('div'),
    grid = el('div'),
    from = zoneOf(t)
  pop.id = 'mutts-zone-picker'
  grid.className = 'zp-grid'
  pop.append(el('b', 'Combat Zone'), grid)
  for (const n of combatZones) {
    const control = button(String(n), () => {
      pop.remove()
      if (n !== from) movePrompt(t, n)
    })
    control.className = n === from ? 'curr' : ''
    control.disabled = !!from && !globalThis.game.user.isGM && Math.abs(n - from) > 1
    grid.append(control)
  }
  document.body.append(pop)
  pop.style.left = Math.max(6, Math.min(r.right - 237, globalThis.innerWidth - 244)) + 'px'
  pop.style.top = Math.min(r.bottom + 6, globalThis.innerHeight - pop.offsetHeight - 6) + 'px'
  const dismiss = (e) => {
    if (!pop.contains(e.target)) {
      pop.remove()
      document.removeEventListener('pointerdown', dismiss, true)
    }
  }
  document.addEventListener('pointerdown', dismiss, true)
}
function decorate(parent, anchor, t, carousel = false, hud = false) {
  let b = parent.querySelector(':scope > .mutts-zone')
  if (
    !t ||
    !tokenDoc(t) ||
    t.actor?.type === 'environment' ||
    removed(tokenDoc(t)) ||
    (t.hidden && !globalThis.game.user.isGM && !t.isOwner)
  ) {
    b?.remove()
    return
  }
  const lock = mapped(t.parent),
    canEdit = !lock && tokenDoc(t).isOwner && (globalThis.game.user.isGM || movementTurn(t,tokenDoc(t))),
    n = zoneOf(t) ?? '–'
  const cls = 'mutts-zone icon ' + (carousel ? 'mz-pin' : 'zt')
  if (b && b.classList.contains('mz-pin') !== carousel) {
    b.remove()
    b = null
  }
  if (!b) {
    b = el('button')
    b.type = 'button'
    if (carousel) parent.append(b)
    else if (hud) anchor.after(b)
    else anchor.before(b)
  }
  b.onclick = (e) => {
    e.stopPropagation()
    const active=pendingStep(t)
    if(active)void openCardPrompt(active)
    else if (canEdit) picker(t, b)
  }
  b.onpointerdown = (e) => e.stopPropagation()
  if (!hud && !carousel)
    b.style.setProperty('--mutts-zone-height', (anchor.querySelector('input')?.offsetHeight || 32) + 'px')
  // Carolingian restyles bare sidebar buttons after every tracker render.
  const width = carousel ? 40 : 50,
    height = carousel ? 24 : hud ? 38 : anchor.querySelector('input')?.offsetHeight || 32
  for (const [prop, value] of Object.entries({
    width: width + 'px',
    height: height + 'px',
    'min-height': '0',
    'min-width': '0',
    padding: '0',
    flex: '0 0 auto',
    display: 'grid',
    gap: '0',
    opacity: '1',
    margin: carousel || hud ? '0' : '0 7px 0 1px',
  })) {
    if (b.style.getPropertyValue(prop) !== value) b.style.setProperty(prop, value, 'important')
  }
  const key = JSON.stringify([cls, canEdit, n, lock, t.uuid])
  if (b.dataset.zoneKey === key) return
  b.dataset.zoneKey = key
  b.className = cls
  b.innerHTML = '<i class="fa-solid fa-location-dot"></i><span></span><i class="fa-solid fa-chevron-down"></i>'
  b.querySelector('span').textContent = n
  b.ariaLabel = 'Combat Zone ' + n
  b.dataset.tooltip = lock ? 'Combat Zone determined by token position' : b.ariaLabel
  b.toggleAttribute('data-fixed', !canEdit)
  if (canEdit) b.removeAttribute('aria-disabled')
  else b.setAttribute('aria-disabled', 'true')
}
function refresh() {
  const combat = globalThis.game.combat
  for (const li of document.querySelectorAll(':is(#combat,#combat-popout) li.combatant')) {
    const anchor = li.querySelector(':scope > .token-initiative'),
      c = combat?.combatants.get(li.dataset.combatantId || li.dataset.cloneSourceId)
    const carousel = isCarouselPortrait(li)
    if (anchor || carousel) {
      decorate(li, anchor, c?.token, carousel)
      decorateResponder(li,c?.token,carousel,anchor)
    }
  }
  const elevation = document.querySelector('#token-hud .left .elevation')
  if (elevation)
    decorate(elevation.parentElement, elevation, globalThis.canvas?.tokens?.hud?.object?.document, false, true)
}
export function registerZones() {
  const hooks = globalThis.Hooks
  let pending = false
  const queue = () => {
    if (!pending) {
      pending = true
      globalThis.requestAnimationFrame(() => {
        pending = false
        refreshSteps()
        refresh()
      })
    }
  }
  hooks.on('getSceneControlButtons', (controls) => {
    if (globalThis.game.user.isGM && controls.regions)
      controls.regions.tools.muttsZones = {
        name: 'muttsZones',
        title: 'MUTTS Zone Setup',
        icon: 'fa-solid fa-table-columns',
        order: 90,
        button: true,
        onClick: zoneSetup,
      }
  })
  hooks.on('renderChatMessageHTML',(message,element)=>{
    if(!message.isContentVisible || !message.flags?.mutts?.movement?.pending)return
    const content=element.querySelector('.message-content')
    if(content)stepControls(message,content)
  })
  hooks.on('preMoveToken', (t, move, options) =>
    handleDrag(t, move.destination ?? move.waypoints?.at(-1), options),
  )
  hooks.on('preUpdateToken', (t, data, options) => {
    if (
      !('x' in data || 'y' in data) ||
      options._movement ||
      options.muttsRelocate ||
      data.flags?.mutts?.zone ||
      data['flags.mutts.zone']
    )
      return
    return handleDrag(t, { x: data.x ?? t.x, y: data.y ?? t.y }, options)
  })
  hooks.on('ready', () => {
    const observer = new globalThis.MutationObserver((records) => {
      if (records.some((r) =>
        (r.target === document.body && r.attributeName === 'class') || r.target.closest?.('#combat-popout')
      )) queue()
    })
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'data-clone-source-id'],
    })
    queue()
  })
  for (const event of [
    'canvasReady',
    'renderCombatTracker',
    'renderTokenHUD',
    'updateActor',
    'updateUser',
    'updateCombat',
    'updateToken', 'deleteToken', 'updateItem', 'deleteItem', 'deleteActor',
    'updateCombatant', 'deleteCombatant', 'updateChatMessage', 'deleteChatMessage',
    'createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect',
    'createRegion',
    'deleteRegion',
    'updateRegion',
  ])
    hooks.on(event, queue)
  hooks.on('renderTokenHUD', (hud) => {
    const t = hud.object?.document,
      el = hud.element?.querySelector('.col.right')
    if (t && el && !el.querySelector('.mutts-summons')) {
      const group = document.createElement('div')
      group.className = 'mutts-summons'
      summonActions(group, t)
      if (group.children.length) el.append(group)
    }
  })
}
