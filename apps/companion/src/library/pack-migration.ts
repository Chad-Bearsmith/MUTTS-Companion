import { entityPlay } from '@mutts/core/domain/play'
import type { PlayState, SkillTracker } from '@mutts/core/domain/play'
import { categoryOrder, packLockKey, sheetPackLocks, sheetTagUses } from '@mutts/core/domain/sheet'
import type { CharacterSheet, Flaw, ManualTag, PackLock, SheetTagUse } from '@mutts/core/domain/sheet'
import { isCharacterSheet, isSelectedPackList } from '@mutts/core/domain/sheet-validation'
import { reviewCharacterPacks } from '@mutts/core/library/character-packs'
import { sameReferenceData } from '@mutts/core/library/content-pack'
import type { ContentPack, PreviewEnvironment } from '@mutts/core/library/content-pack'
import { canUseTagDefinition, hasTagBinding, referenceCost, tagSnapshot, tagVariableValue } from '@mutts/core/library/reference'
import type { ReferenceTag } from '@mutts/core/library/reference'

export interface PackMigrationRequest {
  source: PackLock
  target: PackLock
  manualTagKeys: readonly string[]
}

export function migrationTagKey({ independent, owner, tag, baneSlot }: SheetTagUse) {
  const slot = 'function' in owner ? 'skill' : baneSlot ? 'bane' : 'flaw'
  return `${independent?.id ?? 'root'}/${slot}/${owner.id}/${tag.id}`
}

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
  const blockers: string[] = []
  if (!target) {
    blockers.push('The same definition ID is absent from the target version.')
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
    if (!canUseTagDefinition(target, categories, kind)) blockers.push('The target Tag does not fit this Skill or Flaw slot.')
    const targetNames = new Set(target.parameters.map(({ name }) => name))
    const surplus = tag.variables.filter(({ name }) => !targetNames.has(name)).map(({ name }) => name)
    if (surplus.length) blockers.push(`Saved variables absent from the target: ${[...new Set(surplus)].join(', ')}.`)
    for (const parameter of target.parameters) {
      if (!hasTagBinding(tagVariableValue(tag, parameter.name), parameter)) {
        blockers.push(`Review the saved value for ${parameter.name}. The target requires a valid binding.`)
      }
    }
    if (target.parameters.some(({ kind }) => kind === 'tag')) {
      review.push('Review nested Tag references at the table.')
    }
    if (changes.includes('Reference cost')) review.push('Review the build’s point totals at the table.')
  }
  return { use, target, source, changes, blockers, review }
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

function linkedTagComparisons(sheet: CharacterSheet, sourceKey: string, sourcePack: ContentPack | undefined, target: ContentPack) {
  const oldTags = new Map(sourcePack?.tags.map((tag) => [tag.id, tag]))
  const targetTags = new Map(target.tags.map((tag) => [tag.id, tag]))
  return [...sheetTagUses(sheet)].flatMap((use) => {
    const reference = use.tag.reference
    if (!reference || packLockKey(reference) !== sourceKey) return []
    return [compareLinkedTag(use, targetTags.get(reference.definitionId), oldTags.get(reference.definitionId))]
  })
}

function nestedPackIssue(sheet: CharacterSheet, sourceKey: string) {
  for (const { tag } of sheetTagUses(sheet)) {
    for (let nested = tag.nestedTag; nested; nested = nested.nestedTag) {
      if (nested.reference && packLockKey(nested.reference) === sourceKey) {
        return 'Switch nested Tags from this pack to text in Build before migrating. Choose their new library definitions after migration.'
      }
    }
  }
}

export function previewPackMigration(
  sheet: CharacterSheet, selected: readonly PackLock[], source: PackLock, target: ContentPack,
  installed: readonly ContentPack[], bundled: PreviewEnvironment, play?: PlayState,
) {
  const sourceKey = packLockKey(source)
  const sourcePack = installed.find(({ manifest }) => packLockKey(manifest) === sourceKey)
  const tags = linkedTagComparisons(sheet, sourceKey, sourcePack, target)
  const linked = sheetPackLocks(sheet)
  const replaceSource = (lock: PackLock) => packLockKey(lock) === sourceKey ? target.manifest : lock
  const before = reviewCharacterPacks(selected, linked, installed, bundled)
  const after = reviewCharacterPacks(selected.map(replaceSource), linked.map(replaceSource), installed, bundled)
  const tagCatalog = sourcePack && catalogChanges(sourcePack.tags, target.tags)
  const conditions = sourcePack && catalogChanges(sourcePack.conditions, target.conditions)
  const trackers = new Map<string, { key: string; label: string; tracker: SkillTracker }>()
  if (play) {
    for (const { use, changes, review, blockers } of tags) {
      if (!('function' in use.owner) || (!changes.length && !review.length && !blockers.length)) continue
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
    prospectiveIssues: [...after.issues, ...[nestedPackIssue(sheet, sourceKey)].filter((issue) => issue !== undefined)],
  }
}

export function preparePackMigration(
  sheet: CharacterSheet, selected: readonly PackLock[], request: PackMigrationRequest,
  installed: readonly ContentPack[], bundled: PreviewEnvironment,
) {
  const sourceKey = packLockKey(request.source)
  const targetKey = packLockKey(request.target)
  const target = installed.find(({ manifest }) => packLockKey(manifest) === targetKey)
  const linked = sheetPackLocks(sheet)
  if (!target || request.source.packId !== request.target.packId || sourceKey === targetKey ||
      target.manifest.rulesRevision !== bundled.rulesRevision) {
    return { issues: ['Choose a different installed version of this pack that matches the character builder’s rules revision.'] }
  }
  if (![...selected, ...linked].some((pin) => packLockKey(pin) === sourceKey)) {
    return { issues: ['This character no longer uses the source pack version.'] }
  }

  const nestedIssue = nestedPackIssue(sheet, sourceKey)
  if (nestedIssue) return { issues: [nestedIssue] }
  const sourcePack = installed.find(({ manifest }) => packLockKey(manifest) === sourceKey)
  const manual = new Set(request.manualTagKeys)
  const replacements = new Map<ManualTag, ManualTag>()
  const issues: string[] = []
  const { packId, contentVersion, rulesRevision, source } = target.manifest
  const targetPin = { packId, contentVersion, rulesRevision }
  const attribution = `${source.title} by ${source.attribution} · ${source.license}`
  for (const { use, target: definition, blockers } of linkedTagComparisons(sheet, sourceKey, sourcePack, target)) {
    const choice = migrationTagKey(use)
    const { id, label, category, variables } = use.tag
    if (blockers.length && manual.delete(choice)) {
      replacements.set(use.tag, { id, label, category, variables })
    } else if (!definition || definition.category === 'Function' || blockers.length) {
      issues.push(`Choose how to handle ${use.owner.name} · ${label} before applying the migration.`)
    } else {
      replacements.set(use.tag, {
        id, label, category: definition.category, variables,
        reference: { ...targetPin, definitionId: definition.id, snapshot: tagSnapshot(definition, attribution) },
      })
    }
  }
  if (manual.size) issues.push('The reviewed manual Tag choices no longer match this sheet.')
  if (issues.length) return { issues }

  const replace = (tag: ManualTag) => replacements.get(tag) ?? tag
  function replaceSkill<T extends CharacterSheet['skills'][number]>(skill: T): T {
    if (!skill.tags.some((tag) => replacements.has(tag))) return skill
    const migrated = { ...skill, tags: skill.tags.map(replace) }
    delete migrated.gmApprovedNegativeCost
    return migrated
  }
  const replaceFlaw = (flaw: Flaw) => ({ ...flaw, tags: flaw.tags.map(replace), bane: flaw.bane && replace(flaw.bane) })
  const migrated = {
    ...sheet,
    skills: sheet.skills.map((skill) => {
      if (skill.function !== 'Independent' || !skill.entity) return replaceSkill(skill)
      return {
        ...replaceSkill(skill),
        entity: {
          ...skill.entity, skills: skill.entity.skills.map(replaceSkill),
          flaws: skill.entity.flaws.map(replaceFlaw),
        },
      }
    }),
    flaws: sheet.flaws.map(replaceFlaw),
  }
  const selectedPacks = selected.map((pin) => packLockKey(pin) === sourceKey ? targetPin : pin)
  if (!isCharacterSheet(migrated) || !isSelectedPackList(selectedPacks)) {
    return { issues: ['The migration would create an invalid sheet or pack selection. Review the affected Tags and pack choices.'] }
  }
  const resolved = reviewCharacterPacks(selectedPacks, sheetPackLocks(migrated), installed, bundled)
  const current = new Set(reviewCharacterPacks(selected, linked, installed, bundled).issues)
  const newIssues = resolved.issues.filter((issue) => !current.has(issue))
  if (newIssues.length) return { issues: newIssues }
  return { issues: [], sheet: migrated, selectedPacks }
}
