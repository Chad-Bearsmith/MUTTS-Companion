import type { CharacterSheet } from '@mutts/core/domain/sheet'
import { entityPlay, type PlayState } from '@mutts/core/domain/play'
import { linked } from '@mutts/core/library/skill-payment'

// Combat Rules · Deployment Round. Clear existing pools without giving AP
// to entities that have no pool. Autonomous AP refreshes on the first real turn.
export function resetDeploymentAP(play: PlayState): PlayState {
  const reset = (state: PlayState['root']) => state.ap ? { ...state, ap: 0 } : state
  return {
    ...play,
    root: reset(play.root),
    independent: play.independent.map((row) => ({ ...row, state: reset(row.state) })),
  }
}

// Rejoining this encounter restores only pools recorded on departure. A changed
// library sheet or a newly added Independent cannot supply extra AP.
export function departureAP(play?: PlayState) {
  return {
    root: play?.root.ap ?? 0,
    children: Object.fromEntries((play?.independent ?? []).map(row => [row.id, row.state.ap ?? 0])),
  }
}
export type DepartureAP = ReturnType<typeof departureAP>
export function arrivalPlay(play: PlayState, saved?: DepartureAP): PlayState {
  if (!saved) return resetDeploymentAP(play)
  const restore = (state: PlayState['root'], ap: number) => state.ap === null ? state : { ...state, ap }
  return {
    ...play,
    root: restore(play.root, saved.root),
    independent: play.independent.map(row => ({ ...row, state: restore(row.state, saved.children[row.id] ?? 0) })),
  }
}

export type Placement = { zone: number; children: Record<string, number | null> }
export const zones = [1, 2, 3, 4, 5]
export function deployment(sheet: CharacterSheet, play: PlayState, occupied: number[], position?: number, available = zones) {
  const free = available.filter((z) => !occupied.includes(z))
  const allowed = free.length ? free : available
  const children = sheet.skills
    .filter((s) => s.function === 'Independent')
    .map((skill) => {
      const has = (tag: string) => linked(skill).some((t) => t.id === 'independent.' + tag)
      return {
        id: skill.id,
        name: skill.name,
        summon: has('summon'),
        locked: has('x-summon'),
        detached: has('detached'),
        revive: has('revive'),
        damage: entityPlay(play, skill.id).damage,
      }
    })
  return { available, allowed, position: position && allowed.includes(position) ? position : allowed[0], children }
}
export type Deployment = ReturnType<typeof deployment>
export function checkPlacement(plan: Deployment, p: Placement) {
  if (!plan.allowed.includes(p.zone)) throw new Error('Choose an available Combat Zone.')
  const entries = plan.children.map((c) => {
    const z = p.children[c.id]
    if (c.locked ? z !== null : z === null ? !c.summon : !plan.available.includes(z) || (!c.detached && z !== p.zone))
      throw new Error('Review deployment for ' + c.name + '.')
    return [c.id, z] as const
  })
  return Object.fromEntries(entries)
}
export function placementForm(plan: Deployment, root: HTMLElement, found: boolean) {
  function add(parent: HTMLElement, cls: string, text = '', tag = 'div') {
    const n = document.createElement(tag)
    n.className = cls
    n.textContent = text
    parent.append(n)
    return n
  }
  function zone(parent: HTMLElement, label: string, allowed = plan.available) {
    const row = add(parent, 'pr-pair')
    add(row, '', label, 'b')
    const field = document.createElement('select')
    field.ariaLabel = label
    for (const z of plan.available) {
      const option = new Option(String(z) + (allowed.includes(z) ? '' : ' · Occupied'), String(z))
      option.disabled = !allowed.includes(z)
      field.add(option)
    }
    field.value = String(plan.position)
    row.append(field)
    return field
  }
  const body = add(root, 'turn-review pr-deploy pr-stack' + (found ? ' pr-found' : ''))
  const main = zone(body, 'Combat Zone', plan.allowed)
  const read = plan.children
    .filter((c) => c.summon || c.detached)
    .map((c) => {
      const box = add(body, 'pr-box'),
        row = add(box, 'pr-pair')
      const check = document.createElement('input')
      if (c.summon) {
        const label = add(row, 'pr-controls')
        check.ariaLabel = 'Deploy ' + c.name
        check.type = 'checkbox'
        check.checked = !c.locked
        check.disabled = c.locked
        label.append(check, 'Deploy ' + c.name)
        add(row, '', c.locked ? 'Starts Removed' : 'Summon', 'small')
      } else add(row, '', c.name, 'b')
      const details = add(box, 'pr-stack')
      const separate = c.detached ? zone(details, 'Detached · Zone') : undefined
      if (c.revive) add(details, 'pr-pair', 'Revive · Damage ' + c.damage + ' → 0')
      const sync = () => {
        details.style.display = (!c.summon || check.checked) && details.children.length ? '' : 'none'
      }
      check.onchange = sync
      sync()
      return (p: Placement) => {
        p.children[c.id] = c.summon && !check.checked ? null : Number((separate ?? main).value)
      }
    })
  return () => {
    const zone = Number(main.value),
      p = { zone, children: Object.fromEntries(plan.children.map((c) => [c.id, zone])) }
    read.forEach((f) => f(p))
    return p
  }
}
