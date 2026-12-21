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
export function removalOptions(doc, effect, scope) {
  if (!doc?.isOwner && !doc?.testUserPermission?.(globalThis.game.user, 'OBSERVER')) return
  const { state, record } = scope(doc)
  const protectedIds =
    record &&
    permanentSources(record.sheet, reference, doc.documentName === 'Item' ? readItem(doc).entry : undefined)
  return selectableGroups(effect, groupsOf(state.effects), protectedIds).sort((a, b) =>
    a.name.localeCompare(b.name),
  )
}
const modeOf = (roll, effect) => selectionMode(roll.automatic, roll.multiremoval && !effect.binding)
export function removalPicker(roll, effect, options, label, prior, changed) {
  const mode = modeOf(roll, effect)
  const eligible = options.map(groupKey)
  const valid = prior.filter((key) => eligible.includes(key))
  const picks = declaredGroups(mode, eligible, mode === 'one' ? valid.slice(0, 1) : valid)
  const area = el('section'),
    head = el('div')
  area.className = 'mutts-removal'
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
    const key = groupKey(group),
      row = el('div'),
      box = el('input')
    const name = (effect.removeKind ? '' : group.first.kind + ' · ') + group.name
    box.type = 'checkbox'
    box.checked = picks.includes(key)
    box.disabled = mode === 'all'
    box.setAttribute('aria-label', (label ? label + ' · ' : '') + name)
    box.oninput = (e) => {
      e.stopPropagation()
      changed(box.checked ? (mode === 'one' ? [key] : [...picks, key]) : picks.filter((k) => k !== key))
    }
    row.append(box, el('b', name), el('small', 'Magnitude'), el('strong', group.value))
    area.append(row)
  }
  return { area, picks }
}

// Do not publish private condition names, sources or document IDs on the roll.
export const removalId = (message, target, group) => stableId(message.id + '/remove/' + target + '/' + group)
export function removalDeclaration(roller, scope, onChange) {
  const area = el('div')
  let rows = [],
    privateTargets = new Set(),
    drafts = new Map(),
    ignored = new Set()
  function render(profile, targets, late) {
    area.replaceChildren()
    const prior = drafts
    drafts = new Map()
    rows = []
    privateTargets = new Set()
    const next = new Set()
    if (!late)
      for (const [index, effect] of (profile?.effects ?? []).entries()) {
        if (effect?.action !== 'remove') continue
        if (!targets.length) area.append(el('small', 'Declare any conditions at the table before rolling.'))
        for (const { doc, target, label } of targets) {
          const options = removalOptions(doc, effect, scope)
          if (!options) {
            privateTargets.add(target)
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
          rows.push({ index, target, picks, doc: doc.uuid, options: options.map(g => [groupKey(g), g.value]) })
          if (doc.uuid === roller.uuid)
            for (const g of options)
              if (picks.includes(groupKey(g)) && g.first.kind === 'Bane')
                for (const e of g.sources) next.add(e.id)
          area.append(list)
        }
      }
    if (privateTargets.size)
      area.append(el('small', 'The GM will confirm private selections before the D100 rolls.'))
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
    get privateTargets() {
      return [...privateTargets]
    },
    signature: () => JSON.stringify([rows, [...privateTargets]]),
    async snapshot(id, targets, keys) {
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
    const options = removalOptions(doc, effect, scope)
    if (!options) return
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
        const current = removalOptions(doc, effect, scope)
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
