import {incompleteBinding} from './when-variables.ts'
import {whenBinding,whenChoices,whenIssue} from './flaw-events.ts'
import { displayTags } from '../domain/tag-display.ts'
// Portable build definitions only. A copy is not a Wealth & Rewards transfer.
import { bareName, tagDisplayName } from '../domain/bound-name.ts'
import { parseBackupData } from '../domain/backup.ts'
import { emptySheet } from '../domain/sheet.ts'
import type { Skill, Flaw, ManualTag } from '../domain/sheet.ts'
import { hasShape, isCharacterSheet } from '../domain/sheet-validation.ts'
import { coreReference, refreshSheetRules } from './official-rules.ts'
import { attachments } from './rewards.ts'
import { findLinkedTag, tagVariableValue } from './reference.ts'
import { flawCost, incomingSkill, skillCost } from './build-cost.ts'
import { flawWarnings, skillWarnings } from './build-warnings.ts'

export type BuildEntry = Skill | Flaw
export type EntryKind = 'skills' | 'flaws'
export const itemFileLimit = 32 * 1024 * 1024
const format = 'mutts-items'

export function isSkillEntry(entry: BuildEntry): entry is Skill {
  return 'function' in entry
}

export function attachedEntries(entry: BuildEntry, siblings: readonly Skill[]) {
  return isSkillEntry(entry) ? attachments(coreReference, siblings, entry) : []
}

function portable(entries: BuildEntry[], nextId?: () => string) {
  const ids = new Map(entries.map(entry => [entry.id, nextId?.() ?? entry.id]))
  if (ids.size !== entries.length) throw new Error('The file contains duplicate entry IDs.')
  function cleanTag(tag: ManualTag) {
    if (nextId) tag.id = nextId()
    delete tag.creditConfirmed
    if (tag.whenTarget?.id && ids.has(tag.whenTarget.id)) tag.whenTarget.id=ids.get(tag.whenTarget.id)
    if (tag.nestedTag) cleanTag(tag.nestedTag)
    const id = findLinkedTag(coreReference, tag)?.id
    if (id === 'reward-unique.attached-to-x') {
      const x = tag.variables.find(v => v.name === 'X')
      if (x) x.value = ids.get(bareName(x.value)) ?? x.value
    }
  }
  for (const entry of entries) {
    entry.id = ids.get(entry.id)!
    delete entry.layoutList
    entry.tags.forEach(cleanTag)
    if (!isSkillEntry(entry)) {
      if (entry.bane) cleanTag(entry.bane)
      continue
    }
    delete entry.gmApprovedNegativeCost
    if (entry.function !== 'Passive' && entry.buildPoints !== null) entry.total = null
    if (entry.function === 'Independent' && entry.entity) {
      delete entry.entity.showStaticAddButtons
      portable([...entry.entity.skills, ...entry.entity.flaws], nextId)
    }
  }
  return entries
}

function validate(skills: unknown, flaws: unknown) {
  const sheet = { ...emptySheet(), skills, flaws }
  if (!isCharacterSheet(sheet) || !sheet.skills.length && !sheet.flaws.length)
    throw new Error('Check the Skill or Flaw names, points, Tags and Independent builds.')
  refreshSheetRules(sheet)
  if (!isCharacterSheet(sheet)) throw new Error('These Tags need review under the current SRD.')
  return sheet
}

function validatedCopy(entries: readonly BuildEntry[]) {
  const copy: BuildEntry[] = JSON.parse(JSON.stringify(entries))
  return validate(copy.filter(isSkillEntry), copy.filter(e => !isSkillEntry(e)))
}

function prepareFile(sheet: ReturnType<typeof validate>, importing: boolean, nextId?: () => string) {
  portable([...sheet.skills, ...sheet.flaws], nextId)
  if (importing) sheet.skills = sheet.skills.map(skill => incomingSkill(coreReference, skill))
  return { format, schemaVersion: 1, skills: sheet.skills, flaws: sheet.flaws }
}

export function itemFile(entries: readonly BuildEntry[]) {
  return prepareFile(validatedCopy(entries), false)
}

export function importItems(entries: readonly BuildEntry[], nextId?: () => string) {
  return prepareFile(validatedCopy(entries), true, nextId)
}

export function parseItems(text: string, kind?: EntryKind): BuildEntry[] {
  let data: unknown
  try { data = JSON.parse(text) } catch { throw new Error('Choose a valid MUTTS Item JSON file.') }
  // The Items directory can read the standalone entries of a full library too.
  if (data && typeof data === 'object' && 'format' in data && data.format === 'mutts-companion-backup') {
    const entries = parseBackupData(data).savedEntries
    if (!entries?.length) throw new Error('No standalone Skills or Flaws in this library.')
    data = itemFile(entries.map(row => row.entry))
  }
  if (!hasShape(data, ['format', 'schemaVersion', 'skills', 'flaws']) || data.format !== format || data.schemaVersion !== 1)
    throw new Error('Choose a MUTTS Skill or Flaw export (version 1).')
  const sheet = prepareFile(validate(data.skills, data.flaws), true)
  if (kind && !sheet[kind].length) throw new Error('This file has no ' + (kind === 'skills' ? 'Skills.' : 'Flaws.'))
  return kind ? sheet[kind] : [...sheet.skills, ...sheet.flaws]
}

export function copyEntries(entries: readonly BuildEntry[], nextId: () => string, subordinate = false) {
  const file = importItems(entries, nextId)
  if (subordinate && file.skills.some(s => s.function === 'Independent'))
    throw new Error('An Independent can only be added to a Character or Enemy.')
  return file
}

export function itemSummary(entry: BuildEntry) {
  const skill = isSkillEntry(entry)
  const tags = displayTags(entry)
  const parts = [skill ? entry.function : 'Flaw', ...tags.map(tagDisplayName)]
  if (skill && entry.function === 'Independent' && entry.entity)
    parts.push('Skills ' + entry.entity.skills.length, 'Flaws ' + entry.entity.flaws.length)
  return {
    description: parts.join(' · '),
    points: skill ? (entry.buildPoints ?? '—') + ' BP' : (entry.flawPoints ?? '—') + ' FP',
  }
}

export function itemWarnings(entry: BuildEntry, skills: Skill[], subordinate = false): string[] {
  const skill = isSkillEntry(entry)
  const warnings = skill ? skillWarnings(coreReference, entry, subordinate) : flawWarnings(coreReference, entry)
  const cost = skill ? skillCost(coreReference, entry) : flawCost(coreReference, entry)
  if (cost.approvalNeeded || cost.lines.some(line => line.needsCreditApproval)) warnings.unshift('Cost needs approval.')
  for (const tag of skill || !entry.bane ? entry.tags : [...entry.tags, entry.bane]) {
    const id = findLinkedTag(coreReference, tag)?.id
    const x = bareName(tagVariableValue(tag, 'X'))
    if (!x || !id) continue
    if (whenBinding(id) && !incompleteBinding(tag)) {
      const issue=whenIssue(x,whenChoices(skills,true),tag.whenTarget)
      if(issue)warnings.push(x+' · '+issue)
    }
    if (id === 'reward-unique.attached-to-x') {
      const parents = skills.filter(s => s.tags.some(t => findLinkedTag(coreReference, t)?.id === 'reward-unique.transferable')
        && (s.id === x || s.name === x))
      if (parents.length !== 1) warnings.push('Review Attached To · ' + x + ' needs one matching Transferable Skill.')
    } else if (['flaw.n-when-summon-x','flaw-bane.disable-x','flaw-bane.hinder-x','flaw-bane.misfortune-x'].includes(id)
      && !['Health','Stamina'].includes(x) && !skills.some(s => s.name === x || s.id === x)) {
      warnings.push('Review the Skill binding for ' + x + '.')
    }
  }
  if (skill && entry.function === 'Independent' && entry.entity) {
    const { skills: children, flaws } = entry.entity
    for (const child of [...children, ...flaws])
      for (const message of itemWarnings(child, children, true)) warnings.push(child.name + ' · ' + message)
  }
  return [...new Set(warnings)]
}
