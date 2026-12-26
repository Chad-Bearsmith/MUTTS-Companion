import { button, el } from './controls.js'
import { cardRow } from './card-row.js'
import { appliedReceipt, commitReceipt } from './card-receipt.js'
import { finalDegrees } from './final-degrees.ts'

// Keep the original effect groups as the authority for card completion, GM
// requests and follow-ups. Move their live forms, never clones, into the rows.
export function recipientReview({ state, message, roll, reactions, notify, groups }) {
  const { host, lines } = reactions
  host.classList.add('target-review')
  let signature,
    updates = []
  const jobs = (state.resolving ??= new Set())
  function toggle(id) {
    state.currentTarget = state.currentTarget === id ? '' : id
    notify()
  }
  return (roster, history, belongs) => {
    const pending = roster.filter((r) => r.pending)
    if (state.currentTarget !== '' && !pending.some((r) => r.key === state.currentTarget)) state.currentTarget = pending[0]?.key
    const shape = JSON.stringify([roster.map((r) => [r.key, r.label, r.editable, r.pending]), groups.map((g) => g.signature)])
    if (shape !== signature) {
      signature = shape
      updates = []
      host.replaceChildren()
      for (const g of groups) {
        // Archived receipts with no visible token must remain accessible.
        g.node.hidden = !!roster.length
        if (!roster.length) continue
        if (!g.byRecipient) continue
        for (const [uuid, entries] of g.byRecipient ?? []) {
          if (!roster.some((r) => r.recipient.doc.uuid === uuid))
            for (const line of entries) {
              if (!line.classList.contains('mc-recipient-effect')) g.body.append(line)
            }
        }
      }
      if (lines.has('shared')) host.append(lines.get('shared'))
      for (const item of roster) {
        const { key, label, recipient } = item
        const { doc } = recipient
        const uuid = doc.uuid
        const records = history.filter(
          (h) => belongs(h, recipient) && groups.some((g) => h.key === g.key || h.key.startsWith(g.key + '_')),
        )
        const row = cardRow(message.id + '/target/' + key, label)
        row.node.classList.add('target-item')
        host.append(row.node)
        if (!item.pending) {
          const labels = records.map((r) => r.info?.details?.split(' · ')[0] || r.info?.label).filter(Boolean)
          row.update(true, [...new Set(labels)].join(' · ') || 'Resolved')
        } else {
          row.node.firstChild.onclick = (event) => {
            event.preventDefault()
            toggle(key)
          }
          row.body.append(lines.get(key))
          updates.push(() => {
            const result = finalDegrees(
              roll.degrees * (roll.criticalChoice === 'double' ? 2 : 1),
              reactions.get(key, 'opposing'),
              reactions.get(key, 'support'),
              roll.critical ? (roll.degrees < 0 ? 'failure' : 'success') : null,
              false,
              roll,
            )
            const sent = Object.values(message.getFlag('mutts', 'requestedTokens') ?? {}).includes(recipient.token)
            row.update(false, !doc.isOwner && sent ? 'Awaiting GM' : result ? result.degrees + ' FDoS' : '—')
            row.setOpen(state.currentTarget === key)
          })
        }
        const editors = []
        let request = false
        for (const g of groups) {
          const entries = g.byRecipient?.get(uuid) ?? []
          for (const entry of entries) {
            if (!entry.classList.contains('mc-recipient-effect')) {
              row.body.append(entry)
              continue
            }
            if (!doc.isOwner && g.effect.action !== 'remove') {
              entry.hidden = request
              for (const child of entry.children) child.hidden = !child.matches('button,small')
              row.body.append(entry)
              request = true
              continue
            }
            const sub = cardRow(message.id + '/' + key + '/' + g.index, g.effect.label)
            sub.node.classList.add('target-effect')
            sub.body.append(entry)
            row.body.append(sub.node)
            const editor = g.editors.get(uuid)
            if (!editor?.compact) continue
            editors.push({ editor, g })
            updates.push(() => {
              sub.update(editor.check(), editor.check() ? 'Confirmed' : editor.summary())
              editor.apply.hidden = editor.check()
            })
          }
        }
        if (!item.pending) continue
        // Special resolutions (movement, removal and bindings) retain their own
        // validation and choices. Stop the sequence if an extra dialog is needed.
        const remaining = () => editors.filter(({ editor }) => !editor.check())
        async function settle(miss = false) {
          if (jobs.has(uuid)) return
          jobs.add(uuid)
          try {
            if (miss) {
              const keys = editors.map(({ g }) => g.key)
              await commitReceipt(doc, keys[0], 'No Effect', () => {
                if (
                  !doc.isOwner ||
                  !row.node.isConnected ||
                  !item.pending ||
                  editors.some(({ editor }) => !editor.canResolve())
                )
                  throw new Error('Review this recipient again.')
                return { changes: {}, details: 'No Effect', relatedKeys: keys.slice(1) }
              })
              return
            }
            const checks = editors.map(({ editor }) => editor.signature())
            for (const [i, { editor, g }] of editors.entries()) {
              if (editor.signature() !== checks[i]) throw new Error('The recipient changed. Review the remaining effects.')
              if (appliedReceipt(doc, g.key)) continue
              await editor.resolve()
              if (!appliedReceipt(doc, g.key)) break
            }
          } finally {
            jobs.delete(uuid)
            notify()
          }
        }
        const actions = el('div')
        actions.className = 'recipient-actions'
        actions.append(button('Resolve Later', () => toggle(key)))
        const all = button('Apply All Effects', () => settle())
        all.className = 'do-all'
        for (const { editor } of editors)
          editor.bind(() => {
            if (jobs.has(uuid)) return
            if (remaining().length === 1) return settle()
            editor.confirm()
            notify()
          })
        if (
          doc.isOwner &&
          editors.length &&
          !roll.reachable &&
          !roll.removals &&
          groups.every((g) => g.editors.has(uuid) || appliedReceipt(doc, g.key))
        ) {
          actions.append(button('No Effect', () => settle(true)))
        }
        row.body.append(actions, all)
        updates.push(() => {
          all.hidden = remaining().length < 2
          all.disabled = jobs.has(uuid) || editors.some(({ editor }) => !editor.valid())
        })
      }
    }
    for (const g of groups) g.node.hidden = !!roster.length && !g.body.childElementCount
    for (const update of updates) update()
  }
}
