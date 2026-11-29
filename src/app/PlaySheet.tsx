import { useState } from 'react'
import type { ReactNode } from 'react'
import { categoryOrder, emptyIndependentBuild, emptySheet, orderTags, skillFunctions } from '../domain/sheet'
import type { Flaw, IndependentSkill, ManualTag, Skill } from '../domain/sheet'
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

function tagVariables({ variables }: ManualTag) {
  return variables.map(({ name, value }) => `${name} = ${value || '—'}`).join(', ')
}

function TagVariables({ tags }: { tags: ManualTag[] }) {
  const withVariables = tags.filter((tag) => tag.variables.length > 0)
  if (!withVariables.length) return null
  return (
    <ul className="tag-bindings">
      {withVariables.map((tag) => (
        <li key={tag.id}>
          {tagLabel(tag)} · {tagVariables(tag)}
        </li>
      ))}
    </ul>
  )
}

function SkillDetails({ skill, tags }: { skill: Skill; tags: ManualTag[] }) {
  return (
    <div className="sheet-fields">
      <div className="sheet-grid">
        <p>Function <strong>{skill.function}</strong></p>
        <p>Build Points <strong>{skill.buildPoints ?? '—'}</strong></p>
        {skill.function === 'Passive' ? (
          <>
            <p>Static Magnitude <strong>{skill.magnitude ?? '—'}</strong></p>
            <p>Remainder BP <strong>{skill.remainder ?? '—'}</strong></p>
          </>
        ) : (
          <p>{skill.function === 'Independent' ? 'Health Skill Total' : 'Skill Total'} <strong>{skill.total ?? '—'}</strong></p>
        )}
      </div>
      {skill.description && <p className="sheet-description">{skill.description}</p>}
      {tags.length > 0 && (
        <ul className="skill-tag-details" aria-label="Skill Tags">
          {tags.map((tag) => (
            <li key={tag.id}>
              <p><strong>{tagLabel(tag)}</strong>{tag.variables.length > 0 && ` · ${tagVariables(tag)}`}</p>
              {tag.category && <p className="sheet-note">{tag.category}</p>}
              {tag.reference && <p className="sheet-description">{tag.reference.snapshot.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function PlaySheet({ character, independent, children }: {
  character: Character
  independent?: IndependentSkill
  children?: ReactNode
}) {
  const sheet = character.sheet ?? emptySheet()
  const entity = independent ? independent.entity ?? emptyIndependentBuild() : undefined
  const { skills, flaws } = entity ?? sheet
  const description = independent ? independent.description : sheet.description
  const independentTags = independent ? orderTags(independent.tags, categoryOrder.Independent) : []
  return (
    <section className="sheet-fields" aria-labelledby="play-title">
      <h2 id="play-title">Play</h2>
      <p className="sheet-note">Manually entered values</p>
      {description && <p className="sheet-description">{description}</p>}
      {independent ? (
        <section className="panel universal-value">
          <h3>Health</h3>
          <p>Skill Total <strong>{independent.total ?? '—'}</strong></p>
          {entity?.flawAllowance != null && <p>Creation Flaw BP allowance {entity.flawAllowance}</p>}
          {independentTags.length > 0 && <p className="sheet-description">{independentTags.map(tagLabel).join(' ')}</p>}
          <TagVariables tags={independentTags} />
        </section>
      ) : (
        <div className="sheet-grid">
          {(['health', 'stamina'] as const).map((kind) => (
            <section className="panel universal-value" key={kind}>
              <h3>{kind === 'health' ? 'Health' : 'Stamina'}</h3>
              <p>Skill Total <strong>{sheet[kind].total ?? '—'}</strong></p>
              {sheet[kind].buildPoints !== null && <p>{sheet[kind].buildPoints} BP</p>}
            </section>
          ))}
        </div>
      )}
      {children}
      <section className="sheet-fields" aria-labelledby="skills-title">
        <h2 id="skills-title">Skills</h2>
        {!skills.length && <p className="sheet-note">Add Skills in Build.</p>}
        {skillFunctions.map((kind) => {
          const group = skills.filter((skill) => skill.function === kind)
          if (!group.length) return null
          return (
            <section className="sheet-group" key={kind}>
              <h3>{kind}</h3>
              {group.map((skill) => {
                const tags = orderTags(skill.tags, categoryOrder[kind])
                return (
                  <div className="skill-card" key={skill.id}>
                    <details className="sheet-item">
                      <summary>{skillLabel(skill, tags)}</summary>
                      <SkillDetails skill={skill} tags={tags} />
                    </details>
                    {skill.function === 'Independent' && (
                      <a className="independent-link" href={`#/character/${character.id}/independent/${skill.id}`}>
                        Open {skill.name} sheet
                      </a>
                    )}
                  </div>
                )
              })}
            </section>
          )
        })}
      </section>
      <section className="sheet-fields" aria-labelledby="flaws-title">
        <h2 id="flaws-title">Flaws</h2>
        {!flaws.length && <p className="sheet-note">Add Flaws in Build.</p>}
        {flaws.map((flaw) => {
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
