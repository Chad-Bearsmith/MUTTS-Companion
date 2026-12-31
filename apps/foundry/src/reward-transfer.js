import { deleteField } from './field-deletion.js'
import {combatFor,currentEncounter,memberFor,needsDeployment} from './encounter.js'
// Wealth & Rewards → Transferable / Attached To X. Recheck both tokens before paying.
import { counterText, prepareDestination, transferPlan } from '@mutts/core/library/rewards'
import { independentPools } from '@mutts/core/library/skill-trackers'
import { skillCost } from '@mutts/core/library/build-cost'
import { skillBase } from '@mutts/core/library/skill-totals'
import { placement, recoveryRemoved, removed, tokenFor, tokenDoc, zoneOf } from './zone-position.js'
import { sceneRecipients } from './scene-recipients.js'
import { portableSources } from './conditions.js'
import { spentSkill } from './spent-skill.js'
import { casterCombats } from './turns.js'
import { currentScope, storedState } from './play.js'
import { readItem, itemSource, reference } from './exchange.ts'
import { commitReceipt } from './card-receipt.js'
import { documentUpdate, effectOperations } from './cleanup.js'
import { el, choose, button, promptActions, sheetDialog, showDialog, showPanel } from './controls.js'
import { rollExpired, outstanding } from './roll-status.js'
import { reviewedCritical } from './critical.js'
import { pendingEffects } from './transfer-rules.js'
import { icon } from './icons.js'
import { esc } from './effect-panel.js'

const query = 'mutts.transferSkill',
  pending = new Map(),
  reviews = new Map()
const item = (doc) => doc.documentName === 'Item'
function skills(doc) {
  return item(doc)
    ? (readItem(doc).entry.entity?.skills ?? [])
    : doc.items.filter((i) => i.type === 'skill').map((i) => readItem(i).entry)
}
function pools(doc) {
  const allowed = item(doc) ? independentPools(reference, readItem(doc).entry) : { own: true }
  const state = currentScope(doc).state
  const pool = (d, s, parent) => ({ name: d.name, ap: s.defeated || state.defeated ? 0 : (s.ap ?? 0), parent })
  return [
    ...(allowed.own ? [pool(doc, state, false)] : []),
    ...(allowed.parent ? [pool(doc.actor, currentScope(doc.actor).state, true)] : []),
  ]
}
function available(doc, entries) {
  const state = currentScope(doc).state
  if (spentSkill(entries[0], state)) throw new Error('This Reward is expended.')
  const ids = new Set(entries.map((s) => s.id))
  const children = new Set(
    item(doc)
      ? []
      : doc.items.filter((i) => i.type === 'skill' && readItem(i).entry.function === 'Independent').map((i) => i.uuid),
  )
  for (const message of globalThis.game.messages) {
    const snapshot = message.flags.mutts?.rollCard
    if (!snapshot || (snapshot.roller !== doc.uuid && !children.has(snapshot.roller)) || rollExpired(snapshot)) continue
    if (!ids.has(snapshot.skillId)) {
      if (!children.has(snapshot.roller) || !ids.has(readItem(globalThis.fromUuidSync(snapshot.roller)).entry.id))
        continue
    }
    const roll = reviewedCritical(message, snapshot),
      flags = message.flags.mutts
    if (
      outstanding(message, roll) ||
      pendingEffects(message.id, roll, flags.selectedRecipients, Object.values(flags.history ?? {}), flags.removals)
    )
      throw new Error('Finish the pending use of ' + roll.name + ' before transferring it.')
  }
  return state
}
function describe(from, id, links) {
  const plan = transferPlan(reference, skills(from), id, links)
  if (plan.problem || plan.pending) throw new Error(plan.problem ?? 'Choose each attachment’s parent.')
  const state = available(from, plan.entries)
  const rows = plan.entries.map((s) => {
    const base = skillBase(s, skillCost(reference, s))
    const counter = state.trackers.find((t) => t.automatic && t.skillId === s.id)
    return {
      name: s.name,
      count: counter?.count,
      max: counter?.resetTo,
      stat:
        s.function +
        ' · ' +
        (s.function === 'Passive' ? 'Static Magnitude ' : 'Skill Total ') +
        (base.total ?? base.magnitude ?? '—'),
      uses: counterText(state, s),
    }
  })
  return { plan, rows, signature: JSON.stringify([plan.entries, rows]) }
}
function bundle(rows) {
  const box = el('div')
  box.className = 'reward-bundle'
  for (const [i, row] of rows.entries()) {
    const line = el('div'),
      title = el('div')
    const name = el('strong', row.name)
    if (i) name.insertAdjacentHTML('afterbegin', icon('attached'))
    title.append(name)
    if (!i) title.append(el('small', row.stat))
    const usage = el(i ? 'small' : 'b', row.uses || (i ? 'Attached Skill' : ''))
    if (!i && row.max) {
      const meter = el('span')
      meter.className = 'reward-meter'
      for (let n = 0; n < Math.min(10, row.max); n++) {
        const segment = el('i')
        if (n < row.count) segment.className = 'remaining'
        meter.append(segment)
      }
      usage.append(meter)
    }
    line.append(title, usage)
    box.append(line)
  }
  return box
}
function chat(data) {
  const { rows, source, target, cost } = data
  const detail = rows
    .slice(1)
    .map((r) => '<small>Attached Skill · ' + esc(r.name) + (r.uses ? ' · ' + esc(r.uses) : '') + '</small>')
    .join('')
  return (
    '<article class="mutts-chat"><small class="mc-kind">Skill Transfer</small><h3 class="mc-title">' +
    esc(rows[0].name) +
    '</h3><div>' +
    esc(source) +
    ' → <b>' +
    esc(target) +
    '</b></div>' +
    '<div class="mc-transfer">✓ Transferred' +
    (rows[0].uses ? ' · ' + esc(rows[0].uses) : '') +
    '</div>' +
    detail +
    '<small>' +
    esc(cost) +
    '</small></article>'
  )
}
// An Independent can be the Reward itself, or the sender of another Reward.
// Only participants must be present. Transferring a removed Skill keeps it removed.
export function transferAvailable(doc, combats) {
  return !combats.some(combat => removed(doc,combat) || recoveryRemoved(doc.actor ?? doc,combat))
}

// Outside combat neither party pays. Combat transfers require two current
// participants, using the actual Independent token's Zone when detached.
export function transferPair(from,to,token=tokenFor(to)){
  const c=currentEncounter()
  const target=tokenDoc(token)??to
  const source=combatFor(from)
  const receiver=combatFor(target,token)
  if(source!==receiver)return false
  if(!source)return !c || !memberFor(target,undefined,c)
  const origin=tokenFor(from)
  if(!origin || !token || !transferAvailable(from,[c]) || !transferAvailable(target,[c]) ||
      needsDeployment(memberFor(from,origin,c),c) || needsDeployment(memberFor(target,token,c),c))return false
  const zone=zoneOf(origin)
  return !!zone && zone===zoneOf(token)
}

function checkParticipants(from,to,token) {
  const combats = casterCombats(from.uuid)
  if (!transferAvailable(from,combats) || (to && !transferAvailable(to,combats)))
    throw new Error('Removed combatants cannot transfer or receive Skills.')
  if(to && !transferPair(from,to,token))throw new Error('Both participants must be outside combat or in the same Combat Zone of this encounter.')
  return combats
}

export function transferPlacement(child,copy,to,combats,leaving,arriving) {
  const id=readItem(child).entry.id
  const activeLocks=[]
  for (const combat of combats) {
    const prior=placement(child,combat)
    const locked=recoveryRemoved(child,combat)
    if (locked) activeLocks.push(combat.id)
    if (!prior || !Object.hasOwn(prior.children ?? {},id)) continue
    const key='flags.mutts.placements.'+combat.id+'.children.'
    leaving[key+id]=deleteField()
    arriving[key+id]=prior.children[id]
  }
  // A recovery lock is versioned against its owner's scene cleanup.
  if (copy.flags?.mutts?.recoveryLock) {
    if (activeLocks.length) copy.flags.mutts.recoveryLock={
      revision:to.getFlag('mutts','cleanupRevision')??'initial',combats:activeLocks
    }
    else delete copy.flags.mutts.recoveryLock
  }
}

function offer(from, to, selection) {
  if (!from?.isOwner || !to?.isOwner || from.uuid === to.uuid) throw new Error('Review both transfer participants.')
  const { id, links, combat, recipientPays, parent, signature } = selection
  const token=globalThis.fromUuidSync(selection.token)
  if(!token || tokenDoc(token)?.uuid!==to.uuid || !token.parent?.tokens?.has(token.id) ||
    token.parent!==globalThis.canvas?.scene || selection.encounter!==combatFor(from)?.id)
    throw new Error('Review the transfer participants and encounter.')
  const combats = checkParticipants(from,to,token)
  const info = describe(from, id, links)
  if (signature !== info.signature || combat !== combats.length > 0)
    throw new Error('The Skill or combat changed. Review the transfer again.')
  const { entries } = info.plan
  if (item(to) && entries.some((s) => s.function === 'Independent'))
    throw new Error('An Independent cannot own another Independent.')
  const destination = prepareDestination(reference, skills(to), entries)
  const who = recipientPays ? to : from
  const pool = combat && pools(who).find((p) => p.parent === parent)
  if (combat && (!pool?.ap || pool.ap !== selection.ap)) throw new Error('Review the current AP pool.')
  const payer = combat && (parent ? who.actor : who)
  const data = {
    rows: info.rows,
    source: from.name,
    target: to.name,
    cost: combat ? pool.name + ' · ' + pool.ap + ' → ' + (pool.ap - 1) + ' AP' : 'Outside Combat · No AP',
  }
  return { plan: info.plan, destination, payer, pool, data, combats }
}

async function commit(from, to, selection) {
  await commitReceipt(
    from,
    selection.ticket,
    'Transfer Skill',
    () => {
      const { plan, destination, payer, pool, data, combats } = offer(from, to, selection)
      const leaving={}, arriving={}
      const { entries, remaining } = plan,
        ids = new Set(entries.map((s) => s.id))
      const docs = new Map(),
        operations = []
      function edit(doc) {
        if (!docs.has(doc)) docs.set(doc, JSON.parse(doc.system.portable))
        return docs.get(doc)
      }
      const left = storedState(from, edit(from)),
        right = storedState(to, edit(to))
      if (payer) storedState(payer, edit(payer)).ap = pool.ap - 1
      const moving = item(from) ? [] : from.items.filter((i) => i.type === 'skill' && ids.has(readItem(i).entry.id))
      if (item(to) && moving.some((i) => i.effects.size || Object.keys(i.flags ?? {}).length))
        throw new Error('This Skill has native effects or flags. Transfer to an Actor to preserve them.')
      function replace(doc, list) {
        if (item(doc)) {
          const build = (edit(doc).entry.entity ??= { skills: [], flaws: [], flawAllowance: null })
          build.skills = list
        } else {
          for (const i of doc.items.filter((i) => i.type === 'skill')) {
            const old = readItem(i).entry,
              next = list.find((s) => s.id === old.id)
            if (next && JSON.stringify(old.tags) !== JSON.stringify(next.tags)) edit(i).entry.tags = next.tags
          }
        }
      }
      replace(from, remaining)
      replace(to, item(to) ? [...destination, ...entries] : destination)
      if (moving.length)
        operations.push({ action: 'delete', documentName: 'Item', parent: from, ids: moving.map((i) => i.id) })
      if (!item(to)) {
        const copies = entries.map((s, index) => {
          const native = moving.find((i) => readItem(i).entry.id === s.id)
          if (!native) return itemSource(s, index)
          const copy = native.toObject(),
            raw = JSON.parse(copy.system.portable)
          raw.entry = { ...s }
          delete raw.entry.name
          copy.system.portable = JSON.stringify(raw)
          if (s.function === 'Independent') transferPlacement(native,copy,to,combats,leaving,arriving)
          return copy
        })
        operations.push({ action: 'create', documentName: 'Item', parent: to, keepId: !!moving.length, data: copies })
        for (const m of moving.filter((i) => readItem(i).entry.function === 'Independent')) {
          for (const scene of globalThis.game.scenes) {
            const tokens = scene.tokens.filter((t) => t.getFlag('mutts', 'independentItem') === m.uuid)
            if (tokens.length)
              operations.push({
                action: 'update',
                documentName: 'Token',
                parent: scene,
                updates: tokens.map((t) => ({
                  _id: t.id,
                  actorId: to.id,
                  'flags.mutts.independentItem': to.uuid + '.Item.' + m.id,
                })),
              })
          }
        }
      }
      for (const field of ['trackers', 'improvement', 'skillUses']) {
        const belongs = (row) => ids.has(field === 'skillUses' ? row.id : row.skillId)
        if (!left[field]?.some(belongs)) continue
        ;(right[field] ??= []).push(...left[field].filter(belongs))
        left[field] = left[field].filter((row) => !belongs(row))
      }
      const oldEffects = currentScope(from).state.effects,
        newEffects = currentScope(to).state.effects
      const own = (e) => entries.some((s) => e.id.startsWith('auto:' + s.id + '/'))
      operations.push(
        ...effectOperations(from, portableSources(oldEffects.filter((e) => !own(e)))),
        ...effectOperations(to, portableSources([...newEffects, ...oldEffects.filter(own)])),
      )
      left.effects = []
      right.effects = []
      for (const [doc, value] of docs)
        if (doc !== from) operations.push(documentUpdate(doc, { ...(doc === to && arriving), 'system.portable': JSON.stringify(value) }))
      operations.push({
        action: 'create',
        documentName: 'ChatMessage',
        data: [{ speaker: globalThis.ChatMessage.getSpeaker({ actor: from.actor ?? from }), content: chat(data) }],
      })
      return {
        changes: { ...leaving, 'system.portable': JSON.stringify(edit(from)) },
        operations,
        details: 'Transferred to ' + to.name + ' · ' + data.cost,
      }
    },
    to.uuid,
  )
}

// Only the active GM coordinates cross-owner writes. Query sender identities come
// from Foundry. Never accept serialized Item, AP or receipt changes from a peer.
function resolvePair(request, user) {
  const from = globalThis.fromUuidSync(request.from),
    token = globalThis.fromUuidSync(request.token)
  if (
    !user.active ||
    !['Actor', 'Item'].includes(from?.documentName) ||
    !from.testUserPermission(user, 'OWNER') ||
    (item(from) && (!from.actor || from.type !== 'skill' || readItem(from).entry.function !== 'Independent')) ||
    from.type === 'environment' ||
    token?.documentName !== 'Token' ||
    token.hidden ||
    token.parent.id !== user.viewedScene || token.parent!==globalThis.canvas?.scene ||
    !token.parent.tokens.has(token.id)
  )
    throw new Error('Choose a current scene token and a Skill you own.')
  const to = sceneRecipients({ scene: { tokens: [token] } }, true)[0]?.doc
  if (!to || to.uuid === from.uuid) throw new Error('Choose another recipient.')
  checkParticipants(from,to,token)
  return { from, to }
}
function approval(ticket, data) {
  const dialog = sheetDialog('Transfer Request', 'For ' + data.target)
  dialog.classList.add('reward-review')
  reviews.set(ticket, dialog)
  dialog.append(bundle(data.rows), el('p', data.source + ' → ' + data.target), el('strong', data.cost))
  const accept = button('Accept Transfer', () => dialog.close('yes'))
  accept.className = 'primary'
  const footer = el('footer')
  footer.className = 'actions'
  footer.append(
    button('Decline', () => dialog.close()),
    accept,
  )
  dialog.append(footer)
  return new Promise((resolve) => {
    const timer = globalThis.setTimeout(() => dialog.close(), 120000)
    dialog.onclose = () => {
      globalThis.clearTimeout(timer)
      reviews.delete(ticket)
      resolve(dialog.returnValue === 'yes')
    }
    showPanel(dialog)
  })
}
export function registerTransfers() {
  globalThis.CONFIG.queries[query] = async (request, { user }) => {
    const { game } = globalThis
    const { job, ticket } = request
    if (user.isActiveGM && job === 'review') return approval(ticket, request.data)
    if (user.isActiveGM && job === 'dismiss') {
      reviews.get(ticket)?.close()
      return true
    }
    if (!game.user.isActiveGM || !user.active) throw new Error('An active GM is required.')
    if (job === 'withdraw') {
      const task = pending.get(ticket)
      if (task?.user !== user.id) return false
      pending.delete(ticket)
      if (task.seat.isSelf) reviews.get(ticket)?.close()
      else await task.seat.query(query, { job: 'dismiss', ticket })
      return true
    }
    const { from, to } = resolvePair(request, user)
    if (job === 'pools') {
      describe(from, request.id, request.links)
      if (!casterCombats(from.uuid).length) throw new Error('Review the current combat.')
      return pools(to).map((p) => ({ ...p, name: p.parent ? 'Parent' : globalThis.fromUuidSync(request.token).name }))
    }
    if (
      job !== 'request' ||
      typeof ticket !== 'string' ||
      !/^[-a-f0-9]{36}$/.test(ticket) ||
      pending.has(ticket) ||
      [...pending.values()].some((p) => p.from === from.uuid && p.id === request.id)
    )
      throw new Error('Review pending requests.')
    const { data } = offer(from, to, request)
    const seat =
      game.users.find((u) => u.active && !u.isGM && u.id !== user.id && to.testUserPermission(u, 'OWNER')) ?? game.user
    const task = { seat, user: user.id, from: from.uuid, id: request.id }
    pending.set(ticket, task)
    try {
      const accepted = seat.isSelf
        ? await approval(ticket, data)
        : await seat.query(query, { job: 'review', ticket, data }, { timeout: 130000 })
      if (pending.get(ticket) !== task) return 'withdrawn'
      pending.delete(ticket)
      if (accepted !== true) return 'declined'
      const latest = resolvePair(request, user)
      if (
        !game.user.isActiveGM ||
        latest.from !== from ||
        latest.to !== to ||
        !seat.active ||
        !to.testUserPermission(seat, 'OWNER') ||
        JSON.stringify(offer(from, to, request).data) !== JSON.stringify(data)
      )
        throw new Error('The transfer changed. Please review again.')
      await commit(from, to, request)
      return 'accepted'
    } finally {
      if (pending.get(ticket) === task) pending.delete(ticket)
    }
  }
}

async function sendRequest(gm, request, info, label) {
  const waiting = sheetDialog('Transfer Pending', info.rows[0].name)
  const withdraw = button('Withdraw Request', async () => {
    if (await gm.query(query, { job: 'withdraw', ticket: request.ticket })) waiting.close()
  })
  waiting.querySelector('.heading button').remove()
  waiting.addEventListener('cancel', (e) => e.preventDefault())
  waiting.append(
    bundle(info.rows),
    el('p', 'Waiting for ' + label + ' or the GM. Ownership and AP stay unchanged until acceptance.'),
    withdraw,
  )
  showPanel(waiting)
  try {
    const outcome = await gm.query(query, request, { timeout: 145000 })
    if (outcome !== 'accepted') globalThis.ui.notifications.info('Transfer ' + outcome + '. No AP spent.')
  } finally {
    waiting.close()
  }
}

export function transferDialog(from, id) {
  if (!from.isOwner) throw new Error('Only an owner can transfer this Skill.')
  const combats = checkParticipants(from)
  const combat = combats.length > 0,
    links = {}
  const dialog = sheetDialog('Transfer Skill', from.name)
  dialog.classList.add('reward-dialog')
  const summary = el('div'),
    form = el('div'),
    controls = el('div')
  dialog.append(summary, form, controls)
  let pay = false,
    parent,
    recipient,
    sequence = 0
  const targets = () => sceneRecipients(undefined,undefined,undefined,undefined,false,{roller:from.uuid})
    .filter(r => r.doc.uuid!==from.uuid && r.token && transferPair(from,r.doc,globalThis.fromUuidSync(r.token)))
  function draw() {
    const current = ++sequence
    summary.replaceChildren()
    form.replaceChildren()
    controls.replaceChildren()
    const plan = transferPlan(reference, skills(from), id, links),
      state = currentScope(from).state
    for (const s of plan.pick) {
      const field = choose(form, 'Which ' + plan.entries[0].name + ' Owns ' + s.name + '?', [
        ['', 'Choose a Skill'],
        ...plan.parents.map((p, i) => [
          p.id,
          p.name + ' #' + (i + 1) + (p.id === id ? ' · Transferring' : ' · Staying') + ' ' + counterText(state, p),
        ]),
      ])
      field.value = links[s.id] ?? ''
      field.onchange = () => {
        links[s.id] = field.value
        draw()
      }
    }
    if (plan.pending) {
      summary.append(el('strong', plan.entries[0].name))
      return
    }
    let info
    try {
      info = describe(from, id, links)
    } catch (e) {
      summary.append(
        el('strong', plan.entries[0].name),
        el('p', e.message),
        button('Back to Sheet', () => dialog.close()),
      )
      return
    }
    summary.append(bundle(info.rows))
    const rows = targets().filter((r) => !item(r.doc) || !plan.entries.some((s) => s.function === 'Independent'))
    if (!rows.length) {
      form.append(el('p', combat ? 'No eligible recipient in the same Combat Zone.' : 'No other eligible tokens outside combat on this scene.'))
      return
    }
    const select = choose(
      form,
      'Recipient',
      rows.map((r) => [r.token, r.label]),
    )
    if (combat) {
      const label = el('span', 'Recipient')
      label.className = 'reward-label'
      label.append(el('small', 'Same Combat Zone Required'))
      select.parentElement.firstChild.replaceWith(label)
    }
    select.value = recipient ?? rows[0].token
    select.onchange = () => {
      recipient = select.value
      pay = false
      parent = undefined
      draw()
    }
    const row = rows.find((r) => r.token === select.value)
    if (!row) return
    const gm = globalThis.game.users.activeGM,
      remote = !row.doc.isOwner
    const request = { from: from.uuid, token: row.token, id, links, combat, encounter:combats[0]?.id, signature: info.signature }
    if (remote && !gm) {
      controls.append(el('p', 'A GM must be online to receive a transfer request.'))
      return
    }
    function renderPayments(other) {
      if (current !== sequence) return
      controls.replaceChildren()
      let pool
      if (combat) {
        const options = [pools(from), other],
          active = options[Number(pay)]
        const best = (list) => list.find((p) => p.ap > 0) ?? list[0]
        pool = active.find((p) => p.parent === parent) ?? best(active)
        const buttons = el('div')
        buttons.className = 'reward-payers'
        for (const [i, label] of [from.name, row.label].entries()) {
          const selected = pay === !!i,
            p = selected ? pool : best(options[i])
          const btn = button('', () => {
            pay = !!i
            parent = undefined
            renderPayments(other)
          })
          btn.setAttribute('aria-pressed', String(selected))
          btn.disabled = !options[i].some((p) => p.ap > 0)
          btn.append(
            el('strong', label + (selected ? ' ✓' : '')),
            el('small', p?.ap ? (p.parent ? 'Parent · ' : '') + p.ap + ' → ' + (p.ap - 1) + ' AP' : 'No AP Available'),
          )
          buttons.append(btn)
        }
        controls.append(el('strong', 'Pay 1 AP'), buttons)
        if (active.length > 1) {
          const field = choose(
            controls,
            'AP Pool',
            active.map((p) => [
              String(p.parent),
              (p.parent ? 'Parent' : 'Autonomous') + ' · ' + p.name + ' (' + p.ap + ' AP)',
            ]),
          )
          field.value = String(pool.parent)
          field.onchange = () => {
            parent = field.value === 'true'
            renderPayments(other)
          }
        }
      }
      const submit = button(remote ? 'Request Transfer' : 'Confirm Transfer', async () => {
        if (!targets().some((r) => r.token === row.token && r.doc.uuid === row.doc.uuid))
          throw new Error('Review the recipient again.')
        const selection = {
          ...request,
          job: 'request',
          ticket: crypto.randomUUID(),
          recipientPays: pay,
          parent: pool?.parent,
          ap: pool?.ap,
        }
        if (remote) {
          dialog.close()
          await sendRequest(gm, selection, info, row.label)
        } else {
          await commit(from, row.doc, selection)
          dialog.close()
        }
      })
      submit.disabled = combat && !pool?.ap
      controls.append(promptActions(dialog, submit))
    }
    if (!combat || !remote) renderPayments(combat ? pools(row.doc) : [])
    else {
      controls.append(el('small', 'Checking available AP…'))
      gm.query(query, { ...request, job: 'pools' })
        .then(renderPayments)
        .catch((e) => {
          if (current === sequence) controls.textContent = e.message
        })
    }
  }
  draw()
  showDialog(dialog)
}
