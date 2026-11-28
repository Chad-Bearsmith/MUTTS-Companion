import { useState } from 'react'
import { categoryOrder, emptySheet, orderTags, skillFunctions } from '../domain/sheet'
import type { Flaw, ManualTag, Skill } from '../domain/sheet'
import type { Character } from '../domain/character'
import { CharacterChangedError } from '../storage/characters'
import { ExportBackupButton } from './Backups'

function tagLabel({ label }: ManualTag) {
  return label.startsWith('[') && label.endsWith(']') ? label : `[${label}]`
}

function skillLabel(skill: Skill, tags: ManualTag[]) {
  const name = `${skill.name} [${skill.function}]`
  if (skill.function === 'Passive') {
    const leading = tags.filter((tag) => tag.category === 'Unique' || tag.category === 'Restriction')
    const trailing = tags.filter((tag) => !leading.includes(tag))
    return [name, ...leading.map(tagLabel), '–', `Magnitude ${skill.magnitude ?? '—'}`, ...trailing.map(tagLabel)].join(' ')
  }
  return [skill.total ?? '—', name, ...(tags.length ? ['–', ...tags.map(tagLabel)] : [])].join(' ')
}

function flawLabel(flaw: Flaw, tags: ManualTag[]) {
  return [
    `${flaw.name} [Flaw]`, ...tags.map(tagLabel), '–', `Magnitude ${flaw.magnitude ?? '—'}`,
    ...(flaw.bane ? [tagLabel(flaw.bane)] : []),
  ].join(' ')
}

function TagVariables({ tags }: { tags: ManualTag[] }) {
  const withVariables = tags.filter((tag) => tag.variables.length > 0)
  if (!withVariables.length) return null
  return (
    <ul className="tag-bindings">
      {withVariables.map((tag) => (
        <li key={tag.id}>
          {tagLabel(tag)} · {tag.variables.map(({ name, value }) => `${name} = ${value || '—'}`).join(', ')}
        </li>
      ))}
    </ul>
  )
}

export function PlaySheet({ character }: { character: Character }) {
  const sheet = character.sheet ?? emptySheet()
  return (
    <section className="sheet-fields" aria-labelledby="play-title">
      <h2 id="play-title">Play</h2>
      <p className="sheet-note">Manually entered values</p>
      {sheet.description && <p className="sheet-description">{sheet.description}</p>}
      <div className="sheet-grid">
        {(['health', 'stamina'] as const).map((kind) => (
          <section className="panel universal-value" key={kind}>
            <h3>{kind === 'health' ? 'Health' : 'Stamina'}</h3>
            <p>Skill Total <strong>{sheet[kind].total ?? '—'}</strong></p>
            {sheet[kind].buildPoints !== null && <p>{sheet[kind].buildPoints} BP</p>}
          </section>
        ))}
      </div>
      <section className="sheet-fields" aria-labelledby="skills-title">
        <h2 id="skills-title">Skills</h2>
        {!sheet.skills.length && <p className="sheet-note">Add Skills in Build.</p>}
        {skillFunctions.map((kind) => {
          const skills = sheet.skills.filter((skill) => skill.function === kind)
          if (!skills.length) return null
          return (
            <section className="sheet-group" key={kind}>
              <h3>{kind}</h3>
              {skills.map((skill) => {
                const tags = orderTags(skill.tags, categoryOrder[kind])
                return (
                  <details className="sheet-item" key={skill.id}>
                    <summary>{skillLabel(skill, tags)}</summary>
                    <div className="sheet-fields">
                      <p>Build Points {skill.buildPoints ?? '—'}</p>
                      {skill.function === 'Passive' && <p>Remainder BP {skill.remainder ?? '—'}</p>}
                      {skill.description && <p className="sheet-description">{skill.description}</p>}
                      <TagVariables tags={tags} />
                    </div>
                  </details>
                )
              })}
            </section>
          )
        })}
      </section>
      <section className="sheet-fields" aria-labelledby="flaws-title">
        <h2 id="flaws-title">Flaws</h2>
        {!sheet.flaws.length && <p className="sheet-note">Add Flaws in Build.</p>}
        {sheet.flaws.map((flaw) => {
          const tags = orderTags(flaw.tags, ['Flaw'])
          return (
            <details className="sheet-item" key={flaw.id}>
              <summary>{flawLabel(flaw, tags)}</summary>
              <div className="sheet-fields">
                <p>Flaw Points {flaw.flawPoints ?? '—'}</p>
                {!flaw.bane && <p>No Bane Tag entered.</p>}
                {flaw.description && <p className="sheet-description">{flaw.description}</p>}
                <TagVariables tags={flaw.bane ? [...tags, flaw.bane] : tags} />
              </div>
            </details>
          )
        })}
      </section>
    </section>
  )
}

export function CharacterActions({ character, onDuplicate, onDelete }: {
  character: Character
  onDuplicate: (character: Character) => Promise<void>
  onDelete: (character: Character) => Promise<void>
}) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(action: (character: Character) => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action(character)
    } catch (failure) {
      setConfirm(false)
      setError(failure instanceof CharacterChangedError ? failure.message : 'Could not complete this action. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel character-backup" aria-label="Character actions">
      <div className="backup-actions">
        <ExportBackupButton label="Export character" characterId={character.id} />
        <button className="secondary-button" type="button" disabled={busy || confirm} onClick={() => run(onDuplicate)}>Duplicate character</button>
        <button className="text-button" type="button" disabled={busy || confirm} onClick={() => setConfirm(true)}>Delete character</button>
      </div>
      {confirm && (
        <div role="group" aria-label="Confirm character deletion">
          <p>Delete {character.name} from this library? You can export a backup first.</p>
          <div className="backup-actions">
            <button className="primary-button" type="button" disabled={busy} onClick={() => run(onDelete)}>Confirm deletion</button>
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirm(false)}>Keep character</button>
          </div>
        </div>
      )}
      {error && <p className="notice" role="alert">{error}</p>}
    </section>
  )
}
