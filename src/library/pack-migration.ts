import { entityPlay } from '../domain/play.ts'
import type { PlayState, SkillTracker } from '../domain/play.ts'
import { categoryOrder, packLockKey, sheetPackLocks, sheetTagUses } from '../domain/sheet.ts'
import type { CharacterSheet, PackLock, SheetTagUse } from '../domain/sheet.ts'
import { reviewCharacterPacks } from './character-packs.ts'
import { sameReferenceData } from './content-pack.ts'
import type { ContentPack, PreviewEnvironment } from './content-pack.ts'
import { canUseTagDefinition, hasTagBinding, referenceCost, tagVariableValue } from './reference.ts'
import type { ReferenceTag } from './reference.ts'

function catalogChanges<T extends { id: string; label: string }>(before: readonly T[], after: readonly T[]) {
  const old = new Map(before.map((definition) => [definition.id, definition]))
  const next = new Map(after.map((definition) => [definition.id, definition]))
  return {
    added: after.filter(({ id }) => !old.has(id)),
    removed: before.filter(({ id }) => !next.has(id)),
    changed: after.filter((definition) => old.has(definition.id) && !sameReferenceData(old.get(definition.id), definition)),
  }
}

function compareLinkedTag(use: SheetTagUse, target: ReferenceTag | undefined, source: ReferenceTag | undefined) {
  const { tag, owner, baneSlot } = use
  const snapshot = tag.reference!.snapshot // Only exact linked instances enter this comparison.
  const changes: string[] = []
  const review: string[] = []
  if (!target) {
    review.push('The same definition ID is absent from the target version. Choose a replacement or keep this Tag manual.')
  } else {
    if (snapshot.label !== target.label) changes.push('Library label')
    if (snapshot.description !== (target.ruleText ?? target.summary ?? '')) changes.push('Rule text')
    if (snapshot.printedCost !== referenceCost(target) || (source && !sameReferenceData(source.cost, target.cost))) {
      changes.push('Reference cost')
    }
    if (tag.category !== target.category) changes.push('Category')
    if (snapshot.section !== target.section) changes.push('Source section')
    if (source) {
      if (!sameReferenceData(source.parameters, target.parameters)) changes.push('Variables')
      if (!sameReferenceData(source.contexts, target.contexts) || !sameReferenceData(source.functions, target.functions)) {
        changes.push('Allowed contexts or Functions')
      }
      if (source.decisionNote !== target.decisionNote) changes.push('Decision note')
    } else {
      review.push('The source definition is unavailable. Compare variable requirements and eligibility at the table.')
    }

    const kind = 'function' in owner ? owner.function : undefined
    const categories = kind ? categoryOrder[kind] : baneSlot ? ['Bane'] as const : ['Flaw'] as const
    if (!canUseTagDefinition(target, categories, kind)) review.push('The target Tag does not fit this Skill or Flaw slot.')
    const targetNames = new Set(target.parameters.map(({ name }) => name))
    const surplus = tag.variables.filter(({ name }) => !targetNames.has(name)).map(({ name }) => name)
    if (surplus.length) review.push(`Saved variables absent from the target: ${[...new Set(surplus)].join(', ')}.`)
    for (const parameter of target.parameters) {
      if (!hasTagBinding(tagVariableValue(tag, parameter.name), parameter)) {
        review.push(`Review the saved value for ${parameter.name}. The target requires a valid binding.`)
      }
    }
    if (target.parameters.some(({ kind }) => kind === 'tag')) {
      review.push('Review nested Tag references at the table.')
    }
    if (changes.includes('Reference cost')) review.push('Review the build’s point totals at the table.')
  }
  return { use, target, source, changes, review }
}

function dependencyChanges(before: readonly PackLock[], after: readonly PackLock[], migratedId: string) {
  const old = new Map(before.filter(({ packId }) => packId !== migratedId).map((pack) => [pack.packId, pack]))
  const next = new Map(after.filter(({ packId }) => packId !== migratedId).map((pack) => [pack.packId, pack]))
  return [...new Set([...old.keys(), ...next.keys()])].flatMap((packId) => {
    const previous = old.get(packId)
    const target = next.get(packId)
    return previous && target && packLockKey(previous) === packLockKey(target) ? [] : [{ packId, previous, target }]
  })
}

export function previewPackMigration(
  sheet: CharacterSheet, selected: readonly PackLock[], source: PackLock, target: ContentPack,
  installed: readonly ContentPack[], bundled: PreviewEnvironment, play?: PlayState,
) {
  const sourceKey = packLockKey(source)
  const sourcePack = installed.find(({ manifest }) => packLockKey(manifest) === sourceKey)
  const oldTags = new Map(sourcePack?.tags.map((tag) => [tag.id, tag]))
  const targetTags = new Map(target.tags.map((tag) => [tag.id, tag]))
  const tags = [...sheetTagUses(sheet)].flatMap((use) => {
    const reference = use.tag.reference
    if (!reference || packLockKey(reference) !== sourceKey) return []
    return [compareLinkedTag(use, targetTags.get(reference.definitionId), oldTags.get(reference.definitionId))]
  })
  const linked = sheetPackLocks(sheet)
  const replaceSource = (lock: PackLock) => packLockKey(lock) === sourceKey ? target.manifest : lock
  const before = reviewCharacterPacks(selected, linked, installed, bundled)
  const after = reviewCharacterPacks(selected.map(replaceSource), linked.map(replaceSource), installed, bundled)
  const tagCatalog = sourcePack && catalogChanges(sourcePack.tags, target.tags)
  const conditions = sourcePack && catalogChanges(sourcePack.conditions, target.conditions)
  const trackers = new Map<string, { key: string; label: string; tracker: SkillTracker }>()
  if (play) {
    for (const { use, changes, review } of tags) {
      if (!('function' in use.owner) || (!changes.length && !review.length)) continue
      const entity = entityPlay(play, use.independent?.id)
      for (const tracker of entity.trackers) {
        if (tracker.skillId === use.owner.id) {
          const key = `${use.independent?.id ?? 'root'}/${tracker.id}`
          const label = use.independent ? `${use.independent.name} / ${use.owner.name}` : use.owner.name
          trackers.set(key, { key, label, tracker })
        }
      }
    }
  }
  const effectsNeedReview = !conditions || conditions.changed.length || conditions.removed.length ||
    tags.some(({ target: definition, changes }) => !definition || changes.includes('Rule text'))
  const manualEffects = play && effectsNeedReview
    ? play.root.effects.length + play.independent.reduce((count, { state }) => count + state.effects.length, 0)
    : 0
  return {
    sourcePack, tags, tagCatalog, conditions, trackers: [...trackers.values()], manualEffects,
    dependencies: dependencyChanges(before.resolvedPacks, after.resolvedPacks, source.packId),
    currentIssues: before.issues,
    prospectiveIssues: after.issues,
  }
}
