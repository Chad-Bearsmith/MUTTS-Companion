import {registerCardContent} from './card-content.js'
import {memberFor,currentEncounter} from './encounter.js'
import {startPending} from './turns.js'
import {commitReceipt} from './card-receipt.js'
import {openCardPrompt} from './card-prompt.js'
import {offerOccurrence,requireResponses} from './responses.js'
import {eventScope} from './reaction-events.js'
import { combatZones, movementPlan, independentRules } from '@mutts/core/library/combat-zones'
import { paymentPools } from '@mutts/core/library/skill-payment'
import { el, button, sheetDialog, showPanel, field, promptActions, isCarouselPortrait } from './controls.js'
import { at, zoneOf, tokenDoc, relocate, removed, fixed, mapped, placement, sceneZones } from './zone-position.js'
import { currentScope, conditionReduction, storedState } from './play.js'
import { groupsOf } from './effect-panel.js'
import { ruleOf } from './effect-rules.js'
import { documentUpdate } from './cleanup.js'
import { readItem } from './exchange.ts'
import { zoneSetup, registerZoneMenu } from './zone-setup.js'
import { declaring, pendingStep } from './step-lock.js'
export { pendingStep } from './step-lock.js'
import { placeIndependent, refreshPlaceButtons } from './independent-token.js'
import { pendingSummonCritical, renderSummonPreview } from './summoning.js'

// SRD · Movement. A standalone token remains usable outside tracked combat.
function trackedMember(t, doc, combat) {
  if(!combat?.started || combat.active===false)return
  return memberFor(doc,t,combat)
}
function activeCombat(){
  return currentEncounter()
}
export function movementTurn(t, doc, combat = activeCombat()) {
  const member = trackedMember(t, doc, combat)
  return !member || (combat.round > 1 && member.id === combat.combatant?.id)
}

// Keep the last combat position of a fixed Independent across unassigned
// ground. The actual Zone for targeting still comes from the map.
function manualOrigin(t) {
  const doc=tokenDoc(t)
  return zoneOf(t) ?? (fixed(doc) ? placement(doc)?.children?.[readItem(doc).entry.id] : undefined)
}

function canRedeploy(t) {
  const doc=tokenDoc(t)
  if(doc?.documentName!=='Item'||!doc.isOwner||!placement(doc)||removed(doc)||!movementTurn(t,doc))return false
  const rules=independentRules(readItem(doc).entry)
  return rules.detached && rules.summon && !rules.anchored
}

function plan(t, to, correction, paid=false) {
  const doc = tokenDoc(t),
    from = manualOrigin(t)
  if (!doc?.isOwner || !trackedMember(t,doc,activeCombat()) || removed(doc) || !combatZones.includes(to))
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
function movePrompt(t, to, point, choices = sceneZones(t.parent)) {
  const doc = tokenDoc(t)
  const combat = activeCombat()
  const prior=Array.from(document.querySelectorAll('dialog[open][data-move-token]')).find(d=>d.dataset.moveToken===t.uuid)
  if(prior){prior.focus();return}
  const caption = trackedMember(t, doc, combat) ? t.name + ' · Round ' + combat.round : t.name
  const offer=canRedeploy(t),stationary=fixed(doc)
  const dialog = sheetDialog(offer && stationary ? 'Redeploy' : manualOrigin(t) ? 'Move' : 'Set Combat Zone', caption),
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
  const methods=el('div')
  methods.className='move-methods'
  box.append(heading,grid,methods,preview)
  const gm = globalThis.game.user.isGM && manualOrigin(t) ? field(box, 'GM Correction', false, 'checkbox') : null
  let expected,preferSummon=false,redeploy=false
  const confirm = button('Move', async () => {
    const correction = gm?.checked
    if(redeploy){
      if(!canRedeploy(t)||!t.parent.tokens.has(t.id)||!expected||globalThis.canvas.scene!==t.parent||
         (point&&!at(t,point).includes(to)))throw new Error('Review the destination again.')
      const member=trackedMember(t,doc,combat)
      if(member && await startPending(combat,member,combat.round))return
      await placeIndependent(doc,globalThis.canvas,point??t,to,{redeploy:true,expected})
      dialog.close()
      return
    }
    if(combat!==activeCombat())throw new Error('The encounter changed. Review the move.')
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
            methods.remove()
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
    const from = manualOrigin(t)
    current.textContent=from?'Current Zone '+from:''
    const adjacent=!!to && !!from && Math.abs(from-to)===1
    const choice=offer && !gm?.checked
    methods.replaceChildren()
    if(choice && adjacent && !stationary){
      for(const [label,useSummon] of [['Ordinary Move',false],['Redeploy Summon',true]]){
        const b=button(label,()=>{preferSummon=useSummon;render()})
        b.setAttribute('aria-pressed',String(preferSummon===useSummon))
        methods.append(b)
      }
    }
    redeploy=choice && (stationary || !adjacent || preferSummon)
    confirm.textContent=redeploy?'Redeploy':gm?.checked || !from ? 'Set Zone' : 'Move'
    grid.replaceChildren()
    box.querySelector('.total')?.remove()
    preview.replaceChildren()
    confirm.disabled = true
    for (const n of sceneZones(t.parent)) {
      const b = button(String(n), () => {
        to = n
        render()
      })
      b.className = n === from ? 'curr' : n === to ? 'dest' : ''
      b.disabled = !choices.includes(n) || n === from || (!!from && !gm?.checked && !choice && Math.abs(n - from) !== 1)
      grid.append(b)
    }
    if (!to || to === from || !choices.includes(to)) return preview.append(el('small', 'Choose a destination.'))
    try {
      if(redeploy){
        preview.append(el('b','Combat Zone '+(from?from+' → ':'')+to))
        const pending=pendingSummonCritical(doc,combat)
        if(pending){
          preview.append(el('small',pending.reason),button('Open Critical Choice',()=>{
            dialog.close()
            return openCardPrompt(pending.message)
          }))
          return
        }
        expected=renderSummonPreview(preview,doc,t.parent)
        confirm.disabled=false
        return
      }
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
  if(!trackedMember(t,tokenDoc(t),activeCombat()) && !pendingStep(t))return
  const matches = at(t, point),
    from = manualOrigin(t)
  if (removed(tokenDoc(t))) return false
  if (matches.length === 1 && matches[0] === from) return
  const active=pendingStep(t)
  if(active){void openCardPrompt(active);return false}
  if(declaring.has(t.uuid))return false
  // Gaps are ordinary scene space. A single match on re-entry sets the
  // position without a Move, AP debit or Reaction. Overlaps still need a choice.
  if (!matches.length || (!from && matches.length===1)) return
  if (!globalThis.game.user.isGM && !tokenDoc(t).isOwner) return false
  const possible = matches
  movePrompt(t, possible.length === 1 ? possible[0] : undefined, { x: point.x, y: point.y }, possible)
  return false
}
function picker(t, b) {
  document.getElementById('mutts-zone-picker')?.remove()
  const r = b.getBoundingClientRect(),
    pop = el('div'),
    grid = el('div'),
    from = manualOrigin(t)
  pop.id = 'mutts-zone-picker'
  grid.className = 'zp-grid'
  pop.append(el('b', 'Combat Zone'), grid)
  for (const n of combatZones) {
    const control = button(String(n), () => {
      pop.remove()
      if (n !== from) movePrompt(t, n)
    })
    control.className = n === from ? 'curr' : ''
    control.disabled = !!from && !globalThis.game.user.isGM && !canRedeploy(t) && Math.abs(n - from) > 1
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
    !trackedMember(t,tokenDoc(t),activeCombat()) ||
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
        refreshPlaceButtons()
        refreshSteps()
        refresh()
      })
    }
  }
  globalThis.Hooks.once('ready', registerZoneMenu)
  hooks.on('getSceneControlButtons', (controls) => {
    if (!globalThis.game.user.isGM || !controls.regions) return
    const {tools} = controls.regions
    // Keep Select first and leave the native drawing tools in their original order.
    if (tools.select) tools.select.order = 0
    tools.muttsZones = {
      name: 'muttsZones',
      title: 'MUTTS Zone Setup',
      icon: 'fa-solid fa-table-columns',
      order: 1,
      button: true,
      onChange: zoneSetup,
    }
  })
  registerCardContent(hooks,(message,element)=>{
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
    'createToken', 'updateToken', 'deleteToken', 'deleteCombat', 'createCombat', 'updateItem', 'deleteItem', 'deleteActor',
    'createCombatant', 'updateCombatant', 'deleteCombatant', 'updateChatMessage', 'deleteChatMessage',
    'createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect',
    'createRegion',
    'deleteRegion',
    'updateRegion',
  ])
    hooks.on(event, queue)
}
