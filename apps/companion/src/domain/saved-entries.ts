import type { BackupEntry } from '@mutts/core/domain/backup'
import type { Character } from '@mutts/core/domain/character'
import { emptySheet } from '@mutts/core/domain/sheet'
import { isSkillEntry, type BuildEntry, type EntryKind } from '@mutts/core/library/item-exchange'
import { coreReference, refreshSheetRules } from '@mutts/core/library/official-rules'
import { skillBase } from '@mutts/core/library/skill-totals'
import { skillCost } from '@mutts/core/library/build-cost'
import { tagDisplayName } from '@mutts/core/domain/bound-name'

export interface SavedEntry extends BackupEntry {
  id: string
  name: string
  revision: number
}

export function entryKind(entry: BuildEntry): EntryKind {
  return isSkillEntry(entry) ? 'skills' : 'flaws'
}

export function entryRecord({entry, placement}: BackupEntry, revision = 1): SavedEntry {
  return {id:entry.id, name:entry.name, entry, revision, ...(placement && {placement})}
}

export function newEntry(kind: EntryKind, name: string): BuildEntry {
  const base = {id:crypto.randomUUID(), name, description:'', tags:[]}
  return kind === 'skills' ? {...base, function:'Action', total:null, buildPoints:null}
    : {...base, flawPoints:null, magnitude:null, bane:null}
}

function entrySheet(entry: BuildEntry) {
  return {...emptySheet(), [entryKind(entry)]:[entry]}
}

export function refreshEntry(record: SavedEntry) {
  refreshSheetRules(entrySheet(record.entry))
  return record
}

// Adapt one definition to the existing Build editor. No Actor or play state is saved.
export function editorRecord({id,name,revision,entry}: SavedEntry): Character {
  return {id,name,revision,createdAt:'',updatedAt:'',sheet:entrySheet(entry)}
}

export function entryDetails(entry: BuildEntry) {
  if (!isSkillEntry(entry)) return 'Flaw · ' + (entry.flawPoints ?? '—') + ' Flaw Points'
  const first = entry.tags.find(tag => tag.category === 'Effect') ?? entry.tags[0]
  const {total, magnitude} = skillBase(entry, skillCost(coreReference,entry), entrySheet(entry))
  return [entry.function, first && tagDisplayName(first), total !== null && 'Skill Total ' + total,
    magnitude !== null && 'Static Magnitude ' + magnitude].filter(Boolean).join(' · ')
}
