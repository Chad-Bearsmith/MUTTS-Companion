import { orderedTags } from '@mutts/core/domain/tag-display'
import { useState } from 'react'
import { coreReference } from '../library/core'
import { hasTagBinding } from '@mutts/core/library/reference'
import { editableTagCost } from '@mutts/core/library/build-cost'
import { categoryOrder } from '@mutts/core/domain/sheet'
import { alreadyAddedTag, newDuplicateTag } from './build-tag-duplicates'
import { SheetIcon } from './SheetIcon'

import { makeTag, receipt, eligibleTag, cost, name } from '../library/stunting'
import type { StuntDraft, StuntTag } from '../library/stunting'
import type { Skill } from '@mutts/core/domain/sheet'
export function StuntPanel({
  original,
  draft,
  change,
  base,
}: {
  original: Skill
  draft: StuntDraft
  change: (draft: StuntDraft) => void
  base: number
}) {
  const [picking, pick] = useState(true),
    [id, select] = useState(''),
    [vars, bind] = useState<Record<string, string>>({}),
    [query, search] = useState('')
  const [manual, setManual] = useState('')
  const selected = orderedTags(draft.tags, categoryOrder[original.function])
  const all = orderedTags([...original.tags, ...draft.tags], categoryOrder[original.function])
  const eligible = coreReference.tags.filter((d) => eligibleTag(d, original))
  const cats = categoryOrder[original.function]
  const results = eligible.filter((d) =>
    (d.label + ' ' + d.category).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const choice = results.find((d) => d.id === id)
  const candidate = choice && makeTag(choice, vars)
  const unresolved = candidate && cost(candidate) == null
  const price = unresolved
    ? manual.trim() && Number.isSafeInteger(Number(manual)) && Number(manual) >= 0
      ? Number(manual)
      : null
    : candidate
      ? cost(candidate)
      : null
  const bound = choice?.parameters.every((p) => hasTagBinding((vars[p.name] ?? '').trim(), p))
  const duplicate =
    choice &&
    candidate &&
    (alreadyAddedTag(choice, all) ||
      newDuplicateTag([{ ...original, tags: [...all, candidate] }], [{ ...original, tags: all }]))
  const update = (tags: StuntTag[]) => {
    const next = [...original.tags, ...tags]
    const omit = draft.omit.filter((id) => {
      const t = next.find((t) => t.id === id)
      return (
        t &&
        next.some(
          (a) =>
            a.reference?.definitionId === (t.category === 'Restriction' ? 'unique.ignore' : 'unique.versatile'),
        )
      )
    })
    change({ tags, omit })
  }
  function close() {
    pick(false)
    select('')
    bind({})
    search('')
    setManual('')
  }
  function add() {
    if (!candidate || !bound || duplicate || price == null) return
    update([...draft.tags, { ...candidate, id: crypto.randomUUID(), ...(unresolved && { stuntPrice: price }) }])
    close()
  }
  const r = receipt(original, draft, base)
  const versatile = all.some((t) => t.reference?.definitionId === 'unique.versatile'),
    ignore = all.some((t) => t.reference?.definitionId === 'unique.ignore')
  const omittable = all.filter((t) =>
    t.category === 'Restriction'
      ? ignore && editableTagCost(coreReference, t) != null
      : versatile && !['unique.versatile', 'unique.ignore', 'reward.uses'].includes(t.reference?.definitionId ?? ''),
  )
  return (
    <div className="stunt-editor">
      <div className="stunt-heading">
        <div>

          <small className="sheet-note">Temporary Tags for this use</small>
        </div>
        {!picking && (
          <button type="button" className="secondary-button icon-button" onClick={() => pick(true)}>
            <SheetIcon name="Plus" />
            Add Tag
          </button>
        )}
      </div>
      {!!draft.tags.length && (
        <ul className="stunt-tags">
          {selected.map((t) => (
            <li key={t.id}>
              <span>{name(t)}</span>
              <small>{cost(t)} BP</small>
              <button
                className="secondary-button"
                aria-label={'Remove ' + name(t)}
                onClick={() => update(draft.tags.filter((a) => a.id !== t.id))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {picking && (
        <section className="stunt-picker sheet-fields" aria-label="Choose a temporary Tag">
          <label>
            Find a Tag
            <input
              type="search"
              value={query}
              onChange={(e) => search(e.target.value)}
              autoFocus={!matchMedia('(pointer:coarse)').matches}
            />
          </label>
          <label>
            Temporary Tag
            <select
              aria-label="Temporary Tag"
              value={choice?.id ?? ''}
              onChange={(e) => {
                select(e.target.value)
                bind({})
                setManual('')
              }}
            >
              <option value="">Choose a Tag…</option>
              {cats.map((c) => {
                const rows = results.filter((d) => d.category === c).sort((a, b) => a.label.localeCompare(b.label))
                return (
                  rows.length > 0 && (
                    <optgroup key={c} label={c}>
                      {rows.map((d) => (
                        <option value={d.id} key={d.id}>
                          {d.label}
                        </option>
                      ))}
                    </optgroup>
                  )
                )
              })}
            </select>
          </label>
          {!results.length && <small className="sheet-note">No matching Tags.</small>}
          {choice && (
            <>
              <p className="sheet-note">{choice.ruleText}</p>
              {choice.parameters.map((p) => (
                <label key={p.name}>
                  {p.name}
                  {p.kind === 'tag' ? ' · ' + p.categories.join(' or ') : ''}
                  <input
                    type={p.kind === 'integer' ? 'number' : 'text'}
                    step={p.kind === 'integer' ? 1 : undefined}
                    min={p.kind === 'integer' ? (p.minimum ?? undefined) : undefined}
                    max={p.kind === 'integer' ? (p.maximum ?? undefined) : undefined}
                    value={vars[p.name] ?? ''}
                    onChange={(e) => bind({ ...vars, [p.name]: e.target.value })}
                  />
                </label>
              ))}
              {unresolved && bound && (
                <label>
                  Tag Cost at the Table (BP)
                  <input type="number" step="1" value={manual} onChange={(e) => setManual(e.target.value)} />
                </label>
              )}
              {price != null && bound && <small className="sheet-note">Stunt Tag Cost · {price} BP</small>}
              {duplicate && <small className="sheet-note">Already Added</small>}
            </>
          )}
          <div className="condition-actions">
            <button
              type="button"
              className="primary-button"
              disabled={!bound || !!duplicate || price == null}
              onClick={add}
            >
              Add Tag
            </button>
            <button className="secondary-button" type="button" onClick={close}>
              Cancel
            </button>
          </div>
        </section>
      )}
      {omittable.length > 0 && (
        <fieldset className="shared-targets">
          <legend>Omit for This Use</legend>
          {omittable.map((t) => (
            <div key={t.id}>
              <input
                type="checkbox"
                aria-label={'Omit ' + name(t)}
                checked={draft.omit.includes(t.id)}
                onChange={(e) =>
                  change({
                    ...draft,
                    omit: e.target.checked ? [...draft.omit, t.id] : draft.omit.filter((x) => x !== t.id),
                  })
                }
              />{' '}
              {name(t)}
              {t.category === 'Restriction' ? ' · ' + editableTagCost(coreReference, t) : ''}
            </div>
          ))}
        </fieldset>
      )}
      <div className="stunt-total" aria-live="polite">
        <div>
          <strong>Adjusted Skill Total</strong>
          <small>
            {draft.tags.length
              ? base +
                ' − 10 − ' +
                selected.map((t) => cost(t)).join(' − ') +
                (r.ignored ? ' − ' + r.ignored + ' (Ignore)' : '')
              : r.ignored
                ? base + ' − ' + r.ignored + ' (Ignore)'
                : base + ' before stunting'}
          </small>
        </div>
        <output>{r.total}</output>
      </div>
    </div>
  )
}
