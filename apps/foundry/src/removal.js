import {combatFor} from './encounter.js'
// SRD · Selections, Multiple Targets (or Selections), Remove, Delay and Automatic.
import { declaredGroups, selectionMode } from '@mutts/core/library/removal-selection'
import { isEffectActive } from '@mutts/core/library/skill-totals'
import { permanentSources } from '@mutts/core/library/automatic-play'
import { stableId } from './card-history.js'
import { matchesBinding } from './conditions.js'
import { el, button } from './controls.js'
import { groupsOf } from './effect-panel.js'
import { reference, readItem } from './exchange.ts'

export function groupKey(group) {
  return JSON.stringify([
    group.first.kind,
    group.name,
    group.first.target ?? null,
    group.first.catalog?.definitionId ?? null,
  ])
}
export function selectableGroups(effect, groups, protectedIds = new Set()) {
  return groups.filter(
    (g) =>
      g.sources.some((e) => !e.environment && isEffectActive(e) && !protectedIds.has(e.id)) &&
      g.value > 0 &&
      (!effect.removeKind || effect.removeKind === g.first.kind) &&
      (!effect.binding || matchesBinding(g.first, effect.binding)),
  )
}
function eligibleGroups(doc, effect, scope) {
  const { state, record } = scope(doc)
  const protectedIds =
    record &&
    permanentSources(record.sheet, reference, doc.documentName === 'Item' ? readItem(doc).entry : undefined)
  return selectableGroups(effect, groupsOf(state.effects), protectedIds).sort((a, b) =>
    a.name.localeCompare(b.name),
  )
}
export function removalOptions(doc, effect, scope) {
  if (doc?.isOwner || doc?.testUserPermission?.(globalThis.game.user, 'OBSERVER'))
    return eligibleGroups(doc, effect, scope)
}

// Only the selection UI has this exception. Keep the public token placeholder
// everywhere else, including checks for who can inspect or apply a reduction.
export function removalChoices(doc, effect, scope) {
  if (effect?.action !== 'remove') return
  let groups = removalOptions(doc, effect, scope)
  if (!groups) {
    const token = globalThis.canvas?.scene?.tokens?.find(t => t.uuid === doc?.uuid)
    if (!token || token.hidden || !token.object?.isVisible) return
    const link = token.getFlag('mutts', 'independentItem')
    const recipient = link ? globalThis.fromUuidSync(link) : token.actor
    if (!recipient || (recipient.type === 'environment' && !recipient.system.interactible)) return
    if (link && (recipient.type !== 'skill' || readItem(recipient).entry.function !== 'Independent')) return
    groups = eligibleGroups(recipient, effect, scope)
  }
  return groups.map(g => ({ key: groupKey(g), name: g.name, kind: g.first.kind, value: g.value,
    ...(doc.isOwner && { sources: g.sources.map(e => e.id) }) }))
}

const modeOf = (roll, effect) => selectionMode(roll.automatic, roll.multiremoval && !effect.binding)
export function removalPicker(roll, effect, options, label, prior, changed) {
  const mode = modeOf(roll, effect)
  const eligible = options.map(g => g.key)
  const valid = prior.filter((key) => eligible.includes(key))
  const picks = declaredGroups(mode, eligible, mode === 'one' ? valid.slice(0, 1) : valid)
  const area = el('section'),
    head = el('div')
  area.className = 'mutts-removal'
  area.dataset.mode = mode
  head.append(
    el(
      'strong',
      (label ? label + ' · ' : '') +
        (effect.removeKind ? effect.removeKind + 's' : 'Conditions') +
        ' to Reduce',
    ),
    el(
      'small',
      mode === 'all'
        ? 'Automatic · All ' + options.length
        : mode === 'one'
          ? 'Up to 1'
          : picks.length + ' Selected',
    ),
  )
  area.append(head)
  if (!options.length) area.append(el('small', 'No matching conditions.'))
  for (const group of options) {
    const key = group.key, row = el('div')
    const name = (effect.removeKind ? '' : group.kind + ' · ') + group.name
    if (mode !== 'all') {
      const box = el('input')
      box.type = 'checkbox'
      box.checked = picks.includes(key)
      box.setAttribute('aria-label', (label ? label + ' · ' : '') + name)
      box.oninput = (e) => {
        e.stopPropagation()
        changed(box.checked ? (mode === 'one' ? [key] : [...picks, key]) : picks.filter((k) => k !== key))
      }
      row.append(box)
    }
    row.append(el('b', name), el('small', 'Magnitude'), el('strong', group.value))
    area.append(row)
  }
  return { area, picks }
}

// Do not publish private condition names, sources or document IDs on the roll.
export const removalId = (message, target, group) => stableId(message.id + '/remove/' + target + '/' + group)
export function removalDeclaration(roller, scope, onChange) {
  const area = el('div')
  let rows = [],
    unavailable = false,
    drafts = new Map(),
    ignored = new Set()
  function render(profile, targets, late) {
    area.replaceChildren()
    const prior = drafts
    drafts = new Map()
    rows = []
    unavailable = false
    const next = new Set()
    if (!late)
      for (const [index, effect] of (profile?.effects ?? []).entries()) {
        if (effect?.action !== 'remove') continue
        if (!targets.length && !combatFor(roller)) area.append(el('small', 'Declare any conditions at the table before rolling.'))
        for (const { doc, target, label } of targets) {
          const options = removalChoices(doc, effect, scope)
          if (!options) {
            unavailable = true
            area.append(el('small', label + ' · Conditions unavailable. Review your targets.'))
            continue
          }
          const key = index + '/' + target
          const { area: list, picks } = removalPicker(
            profile,
            effect,
            options,
            targets.length > 1 ? label : '',
            prior.get(key) ?? [],
            (value) => {
              drafts.set(key, value)
              onChange()
            },
          )
          drafts.set(key, picks)
          rows.push({ index, target, picks, doc: doc.uuid, options: options.map(g => [g.key, g.value]) })
          if (doc.uuid === roller.uuid)
            for (const g of options)
              if (picks.includes(g.key) && g.kind === 'Bane')
                for (const id of g.sources) next.add(id)
          area.append(list)
        }
      }
    const changed = next.size !== ignored.size || [...next].some((id) => !ignored.has(id))
    ignored = next
    return changed
  }
  return {
    area,
    render,
    get ignored() {
      return ignored
    },
    get unavailable() {
      return unavailable
    },
    signature: () => JSON.stringify([rows, unavailable]),
    async snapshot(id, targets, keys) {
      if (unavailable) throw new Error('Review the available targets.')
      const result = {}
      for (const row of rows) {
        const key = keys[targets.findIndex((t) => t.target === row.target)]
        result[key] ??= {}
        result[key][row.index] = await Promise.all(row.picks.map((k) => removalId({ id }, key, k)))
      }
      return result
    },
  }
}

// On a deferred declaration (or one made privately at the table) lock the
// entire list before the first reduction. Re-read sources before committing it.
export function confirmRemovals(message, roll, key, index, doc, scope) {
  const node = el('div'),
    effect = roll.effects[index]
  let picks = []
  function draw() {
    const options = removalChoices(doc, effect, scope)
    if (!options) return node.replaceChildren(el('small', 'Review the available targets.'))
    const picker = removalPicker(roll, effect, options, '', picks, (value) => {
      picks = value
      draw()
    })
    picks = picker.picks
    node.replaceChildren(picker.area)
    node.append(
      el(
        'small',
        roll.delay?.targets === 'later'
          ? 'Late selections leave the original roll unchanged.'
          : 'Confirm the selections declared at the table.',
      ),
    )
    node.append(
      button('Confirm Selections', async () => {
        const ids = await Promise.all(picks.map((g) => removalId(message, key, g)))
        const current = removalChoices(doc, effect, scope)
        if (
          !current ||
          JSON.stringify(options) !== JSON.stringify(current) ||
          message.getFlag('mutts', 'removals')?.[key]?.[index]
        ) {
          draw()
          throw new Error('Review the current conditions.')
        }
        await message.setFlag('mutts', 'removals.' + key + '.' + index, ids)
      }),
    )
  }
  draw()
  return node
}
