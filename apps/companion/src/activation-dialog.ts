import { placementForm,type Deployment,type Placement } from './deployment.ts'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import type { IndependentSkill } from '@mutts/core/domain/sheet'
import type { PlayState } from '@mutts/core/domain/play'
import { activationCost, type ActivationChoice, type ActivationGroup } from '@mutts/core/library/activation'
import { boonPaymentText, paymentPools } from '@mutts/core/library/skill-payment'

function node<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, text = '', cls = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  parent.append(el)
  return el
}

export type ActivationReceipt = { title: string; changes: string[]; payment: string }

export function activationDialog({ name, groups, play, owner, skill, toggle, submit, createDialog, plan,round=1 }: {
  name: string; groups: ActivationGroup[]; play: PlayState; owner?: IndependentSkill; skill?: string; toggle?: string
  submit: (choice: ActivationChoice, receipt: ActivationReceipt,placement?:Placement) => Promise<void>
  round?:number
  plan?:Deployment
  createDialog?: (title: string, context: string) => HTMLDialogElement
}) {
  const group = groups.find(g => g.skill.id === skill)
  if ((!plan && !groups.length) || (skill !== undefined && !group)) return
  const title = plan?'Deployment':group?.skill.name ?? 'Declare Active Boons'
  const context = plan?name+' · Round '+round:name + (group ? ' · Activated' : ' · Deployment')
  const dialog = createDialog?.(title,context) ?? document.createElement('dialog')
  dialog.classList.add('boon-prompt')
  dialog.setAttribute('aria-label', title)
  if (createDialog) dialog.classList.add('found')
  else {
    const header = node('header',dialog)
    node('div',header,context,'kicker')
    node('h2',header,title)
    const close = node('button',header,'×','close')
    close.setAttribute('aria-label','Close')
    close.onclick = () => dialog.close()
  }
  const placement=plan && placementForm(plan,dialog,!!createDialog)
  if(plan && groups.length)node('strong',dialog,'Activated Boons')
  const selected = new Set<string>()
  const rows: (() => void)[] = []
  for (const g of group ? [group] : groups) {
    const locked = !group && !!g.label
    const block = node('div',dialog,'','grouping' + (locked ? ' locked' : ''))
    const heading = node('div',block,'','groupTitle')
    node('h3',heading,group ? 'Boons' : g.skill.name)
    node('span',heading,g.label || 'Free Action','badge' + (g.label ? '' : ' free'))
    if (locked) {
      const count = g.boons.length
      node('p',block,(count === 1 ? 'This Boon starts' : count === 2 ? 'Both Boons start' : 'All Boons start') + ' inactive on deployment.')
      continue
    }
    for (const boon of g.boons) {
      const line = node('div',block,'','line')
      const input = node('input',line)
      input.type = 'checkbox'
      input.setAttribute('aria-label',effectDisplayName(boon))
      input.disabled = (!!boon.inactivated || boon.eligibility === 'inactive') && !boon.active
      const active = boon.active
      if (!input.disabled && active !== (toggle === boon.id)) selected.add(boon.id)
      node('span',line,effectDisplayName(boon))
      node('b',line,String(boon.current)).title = 'Magnitude'
      const status = node('small',line)
      rows.push(() => {
        input.checked = selected.has(boon.id)
        line.classList.toggle('selected',input.checked)
        status.textContent = boon.inactivated ? 'Inactivated' : boon.eligibility === 'inactive' ? 'Unavailable' : input.checked ? 'Active' : 'Inactive'
      })
      input.onchange = () => {
        if (input.checked) selected.add(boon.id)
        else selected.delete(boon.id)
        sync()
      }
    }
    if (g.boons.some(e => e.eligibility === 'table')) node('p',block,'Check only Boons whose conditions are met.','condition')
  }
  const pools = paymentPools(owner)
  const preview = group && activationCost(group, play, owner, pools[0] ?? '')
  const pay = node('div',dialog,'','payment')
  pay.setAttribute('aria-live','polite')
  const pool = node('select',pay)
  pool.setAttribute('aria-label','Pay From')
  for (const key of pools) pool.add(new Option(key === 'own' ? 'Independent AP' : 'Parent AP',key))
  if (preview?.split) pool.add(new Option('Split AP','split'))
  const split = node('input',pay)
  split.type = 'number'
  split.setAttribute('aria-label','AP from Independent')
  split.min = String(preview?.split?.min ?? 1)
  split.max = String(preview?.split?.max ?? 1)
  split.value = split.min
  if (preview && !preview.available && pools.length > 1) pool.value = preview.split ? 'split' : 'own'
  pool.onchange = split.oninput = sync
  const balance = node('div',pay)
  node('b',balance,'Action Points')
  const total = node('strong',balance)
  const info = node('p',pay)
  const error = node('p',dialog,'','activation-error')
  error.setAttribute('role','alert')
  const footer = node('footer',dialog)
  node('button',footer,'Cancel','plain').onclick = () => dialog.close()
  const apply = node('button',footer,'','primary')
  const payer = () => pool.value === 'split' ? 'split/' + split.value : pool.value
  let receipt = ''
  let busy = false, awaitingUpdate = false
  function sync() {
    rows.forEach(render => render())
    if (!group) {
      pay.hidden = true
      apply.textContent = 'Confirm Deployment'
      apply.disabled=busy || awaitingUpdate
      receipt = ''
      return
    }
    const adding = group.boons.some(e => selected.has(e.id) && !e.active)
    const removing = group.boons.some(e => !selected.has(e.id) && e.active)
    const cost = activationCost(group,play,owner,payer())
    pay.hidden = !group.label && (!adding || cost.available)
    const points = adding ? cost.points : 0
    const blocked = adding && (!cost.available || group.invalid || !!group.unmet)
    const ap = cost.ownShare === null ? cost.ap : (play.root.ap ?? 0) + (play.independent.find(i=>i.id===owner?.id)?.state.ap ?? 0)
    pool.hidden = pools.length < 2 || !points
    split.hidden = pool.hidden || pool.value !== 'split'
    balance.hidden = !cost.points
    total.textContent = points > ap ? ap + ' of ' + points + ' AP' : points ? ap + ' → ' + (ap-points) : ap + ' AP'
    const costs = [cost.damage && cost.damage + ' Damage',
      ...cost.counters.map(c => c.label + ' −1'), ...cost.boons.map(boonPaymentText)].filter(Boolean).join(' · ')
    info.textContent = !adding ? removing ? 'Inactivating Boons is free.' : 'Enabling Boons applies ' + group.label + '.'
      : group.unmet ? group.unmet
      : group.invalid ? 'Complete the Restriction in the Skill Editor.'
      : points > ap ? 'Need ' + (points-ap) + ' more AP. No Boons have changed.'
      : blocked ? 'Cannot activate. Check available resources and payment.'
      : !split.hidden ? 'Independent AP above · Parent pays ' + (points - Number(split.value)) + ' AP.'
      : points ? 'One payment covers all Boons enabled together.' : costs || 'Confirm that the Restriction is met.'
    if (adding && points && costs) info.textContent += ' · ' + costs
    pay.classList.toggle('bad',blocked)
    apply.disabled = busy || blocked || (!adding && !removing)
    apply.textContent = points ? 'Spend ' + points + ' AP & Activate' : removing ? adding ? 'Apply Changes' : 'Inactivate' : 'Activate'
    const payment = [points && points + ' AP Paid · ' + ap + ' → ' + (ap-points), costs].filter(Boolean).join(' · ')
    receipt = adding ? payment || group.label || 'Free Action' : 'Free Action'
  }
  apply.onclick = async () => {
    if (busy || apply.disabled) return
    busy = apply.disabled = true
    try {
      const changes = group ? group.boons.filter(b => selected.has(b.id) !== b.active)
        .map(b => effectDisplayName(b) + (selected.has(b.id) ? ' · Activated' : ' · Inactivated'))
        : groups.map(g => g.skill.name + ' · ' + (g.label ? 'Inactive' :
          g.boons.filter(b => selected.has(b.id)).length + '/' + g.boons.length + ' Active'))
      await submit({ skill, selected: [...selected], pool: payer() }, {
        title: group?.skill.name ?? 'Deployment Confirmed', changes, payment: receipt,
      },placement?.())
      dialog.close()
    } catch (e) {
      error.textContent = e instanceof Error ? e.message : 'Review the current sheet again.'
      busy = false
      sync()
    }
  }
  sync()
  dialog.addEventListener('close',() => dialog.remove(),{ once: true })
  document.body.append(dialog)
  dialog.showModal()
  return Object.assign(dialog, {
    setAwaitingUpdate(value: boolean) {
      awaitingUpdate = value
      sync()
    },
  })
}
