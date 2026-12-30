import { boundSummon, summonBinding } from './summon-flaws.ts'
import { manifest as originalManifest, officialCharges, publishedConditions, publishedCore } from '@mutts/data'
import { previousRulesRevisions } from '@mutts/data/rulebook'
import { bareName, tagDisplayName } from '../domain/bound-name.ts'
import type { Character } from '../domain/character.ts'
import type { Effect } from '../domain/play.ts'
import type { CharacterSheet, Flaw, Skill, ManualTag, PackLock } from '../domain/sheet.ts'
import { sheetPackLocks, sheetTagUses } from '../domain/sheet.ts'
import { loadConditionReference } from './condition-reference.ts'
import { loadReferencePack, tagSnapshot } from './reference.ts'

export const coreReference = loadReferencePack(publishedCore.manifest, publishedCore.tagFiles)
export const coreConditions = loadConditionReference(publishedConditions)
const manifest = coreReference.manifest
const definitions = new Map(coreReference.tags.map(tag => [tag.id, tag]))
export const corePin = { packId: manifest.id, contentVersion: manifest.contentVersion, rulesRevision: manifest.rulesRevision }
export const conditionPin = { packId: coreConditions.id, contentVersion: coreConditions.contentVersion, rulesRevision: coreConditions.rulesRevision }
const attribution = `${manifest.source.title} by ${manifest.source.attribution} · ${manifest.source.license} · Formatting adapted`
const historical = new Set([...previousRulesRevisions, originalManifest.rulesRevision, ...Array.from(officialCharges.history.keys(), key => key.split('/')[1])])

function needsRefresh(saved: PackLock, current: PackLock) {
  if (saved.packId !== current.packId) return false
  if (saved.contentVersion === current.contentVersion) return saved.rulesRevision !== current.rulesRevision
  return saved.contentVersion.localeCompare(current.contentVersion, 'en', { numeric: true }) < 0
}

// SRD edition 14 retired the purchasable [Stunt] Tag. Unlinked and third-party Tags keep their identity.
function isRetiredStunt(tag: ManualTag | undefined) {
  const ref = tag?.reference
  return ref?.packId === corePin.packId && ref.definitionId === 'unique.stunt' && !definitions.has(ref.definitionId)
}

// When X follows the chosen portable Skill ID. Historical rolls keep their own text.
export function refreshWhenNames(skills: readonly Skill[], flaws: readonly Flaw[]) {
  let changed=false
  for(const flaw of flaws)for(const tag of flaw.tags){
    // Restriction is a category, not proof of an official link. Custom
    // Restrictions can have the same printed name as an older official Tag.
    const ref=tag.reference
    if((!tag.whenTarget || tag.whenTarget.kind==='Restriction') && ref?.packId===corePin.packId &&
        ref.definitionId.startsWith('flaw.n-when-x')){
      const binding=tag.variables.find(v=>v.name==='X')
      if(binding && confirmedRestriction(binding.value,skills,!!tag.whenTarget && beforeRename(ref.contentVersion),!tag.whenTarget)){
        binding.value=currentRestriction(binding.value)
        changed=true
      }
    }
    if(ref?.packId===corePin.packId && summonBinding(ref.definitionId) && !tag.whenTarget?.id){
      const skill=boundSummon(tag,skills)
      if(skill){
        tag.whenTarget={kind:'Skill',id:skill.id}
        changed=true
      }
    }
    if(tag.whenTarget?.kind!=='Skill' || !tag.whenTarget.id)continue
    const name=skills.find(s=>s.id===tag.whenTarget?.id)?.name
    const x=tag.variables.find(v=>v.name==='X')
    if(name?.trim() && x && x.value!==name){
      x.value=name
      changed=true
    }
  }
  return changed
}

// Edition 45 · Portable definition IDs stay stable. Match complete Restriction
// names only, including bound X values on older sheets and TXT imports.
export function currentRestriction(name:string){
  return name.replace(/^(\[?)Source Only(\]?)$/i,'$1Initiator Only$2')
    .replace(/^(\[?)If Source (?=\S)/i,'$1If Initiator ')
}

function beforeRename(version:string){
  return version.localeCompare('1.1.45','en',{numeric:true}) < 0
}

// A historical roll may contain two identically printed Restrictions.
// Expand both meanings only when the parallel Tag keys prove a custom copy.
export function receiptNames(name:string,roll:{tags?:string[];targetIds?:string[]}) {
  const current=receiptRestriction(name,roll.targetIds)
  if(current===name)return [name]
  const ids=roll.targetIds!.filter(id=>id.startsWith('tag:')||id.startsWith('tag-instance:'))
  const printed=roll.tags
  if(printed?.length===ids.length && printed.some((label,i)=>
    label.toLowerCase()===name.toLowerCase() && ids[i].startsWith('tag-instance:')))return [current,name]
  return [current]
}

// Pre-45 roll cards store a printed name and the exact portable Tag key.
// Never treat spelling alone as authority to reinterpret a custom Tag.
function receiptRestriction(name:string,ids?:readonly string[]){
  const current=currentRestriction(name)
  if(current===name || !ids?.length)return name
  const x=name.replace(/^If Source /i,'').toLowerCase()
  const key=/^Source Only$/i.test(name)?'/restriction.source-only':
    '/restriction.if-source-x?'+encodeURIComponent(JSON.stringify([['X',x]]))
  // The official ID survived the rename. On a newer card the old
  // spelling belongs to a custom Tag, even when both are on that Skill.
  const prefix='tag:'+corePin.packId+'@'
  return ids.some(id=>{
    if(!id.startsWith(prefix)||!id.endsWith(key))return false
    const version=id.slice(prefix.length,id.indexOf('/',prefix.length))
    return /^\d+\.\d+\.\d+$/.test(version) && beforeRename(version)
  })?current:name
}

function confirmedRestriction(value:string,skills:readonly Skill[],legacy:boolean,untyped=false){
  const current=currentRestriction(value)
  if(value===current)return false
  const old=bareName(value).toLowerCase()
  if(untyped && skills.some(s=>bareName(s.name).toLowerCase()===old))return false
  const tags=skills.flatMap(s=>s.tags)
  if(tags.some(t=>t.reference?.packId!==corePin.packId && bareName(tagDisplayName(t)).toLowerCase()===old))return false
  return legacy || tags.some(t=>t.reference?.packId===corePin.packId &&
    ['restriction.source-only','restriction.if-source-x'].includes(t.reference.definitionId) &&
    currentRestriction(bareName(tagDisplayName(t))).toLowerCase()===bareName(current).toLowerCase())
}

// TXT import has already selected an official template. On saved sheets
// object links and local custom definitions take precedence over spelling.
export function currentBinding(id:string,value:string){
  return ['trigger.on-x','restriction.x-activation','independent.x-summon'].includes(id)?currentRestriction(value):value
}

function refreshRestriction(item:ManualTag,skills:readonly Skill[]){
  const ref=item.reference
  if(!ref || ref.packId!==corePin.packId)return false
  let changed=false
  const binding=item.variables.find(v=>v.name==='X')
  if(binding && currentBinding(ref.definitionId,binding.value)!==binding.value &&
      (item.nestedTag ? item.nestedTag.reference?.packId===corePin.packId &&
        ['restriction.source-only','restriction.if-source-x'].includes(item.nestedTag.reference.definitionId) :
        confirmedRestriction(binding.value,skills,beforeRename(ref.contentVersion)))){
    binding.value=currentRestriction(binding.value)
    changed=true
  }
  if(['restriction.source-only','restriction.if-source-x'].includes(ref.definitionId) &&
      (ref.contentVersion===corePin.contentVersion || needsRefresh(ref,corePin))){
    const definition=definitions.get(ref.definitionId)
    if(definition && (item.label!==definition.label||ref.snapshot.label!==definition.label)){
      item.label=definition.label
      item.reference={...corePin,definitionId:ref.definitionId,snapshot:tagSnapshot(definition,attribution)}
      changed=true
    }
  }
  return changed
}

// Mutate detached records only. Keep the instance identity, bindings, overrides and custom Tags.
export function refreshSheetRules(sheet: CharacterSheet, siblings:readonly Skill[] = []) {
  const skills=[...sheet.skills,...siblings]
  let changed = refreshWhenNames(skills,sheet.flaws)
  for(const skill of sheet.skills){
    if(skill.function==='Independent' && skill.entity &&
      refreshWhenNames([...skill.entity.skills,...skills],skill.entity.flaws))changed=true
  }
  for (const { tag, owner, baneSlot, independent } of sheetTagUses(sheet)) {
    if (!baneSlot && isRetiredStunt(tag)) {
      owner.tags = owner.tags.filter(original => original !== tag)
      changed = true
      continue
    }
    for (let item: ManualTag | undefined = tag; item; item = item.nestedTag) {
      if (isRetiredStunt(item.nestedTag)) {
        // Keep the parent (e.g. [On X]) so the player can choose a replacement binding.
        delete item.nestedTag
        const binding = item.variables.find(v => v.name === 'X')
        if (binding) binding.value = ''
        changed = true
      }
      if(refreshRestriction(item,independent?.entity ? [...independent.entity.skills,...skills] : skills))changed=true
      const ref = item.reference
      if (!ref) continue
      const spelling = ref.packId === corePin.packId && ref.definitionId === 'unique.unreducable' &&
        item.label === 'Unreducable' && ref.contentVersion === corePin.contentVersion
      if (!spelling && !needsRefresh(ref, corePin)) continue
      const definition = definitions.get(ref.definitionId)
      if (!definition || definition.category === 'Function') continue
      item.label = definition.label
      item.category = definition.category
      for (const parameter of definition.parameters) {
        if (!item.variables.some(v => v.name === parameter.name)) item.variables.push({name: parameter.name, value: ''})
      }
      item.reference = { ...corePin, definitionId: ref.definitionId, snapshot: tagSnapshot(definition, attribution) }
      changed = true
    }
  }
  return changed
}

export function refreshCondition(effect: Effect) {
  const ref = effect.catalog
  if (!ref || !needsRefresh(ref, conditionPin)) return false
  const definition = coreConditions.conditions.find(item => item.id === ref.definitionId && item.kind === effect.kind)
  if (!definition) return false
  effect.catalog = { ...conditionPin, definitionId: definition.id }
  if (!definition.id.endsWith('.z')) effect.name = definition.label
  return true
}

export function refreshRuleLinks(record: Pick<Character, 'sheet' | 'play' | 'rulesRevision' | 'packLocks'>) {
  let changed = Boolean(record.sheet && refreshSheetRules(record.sheet))
  if (changed && record.sheet) record.packLocks = sheetPackLocks(record.sheet)
  if (record.play) {
    const skills=record.sheet?.skills.flatMap(s=>s.function==='Independent' && s.entity?[s,...s.entity.skills]:[s])??[]
    for (const state of [record.play.root, ...record.play.independent.map(entry => entry.state)]) {
      for (const use of state.skillUses ?? []) {
        for(const tag of use.deferredTags??[])if(refreshRestriction(tag,skills))changed=true
        // Old declarations have no portable Tag keys. Verify against the
        // declaring Skill, never another Skill with a similar Restriction.
        if(!use.result && use.eventTags?.some(k=>/^x:(source only$|if source )/i.test(k))){
          const declared=skills.filter(s=>s.id===use.id)
          use.eventTags=use.eventTags.map(key=>{
            if(!key.startsWith('x:') || !confirmedRestriction(key.slice(2),declared,false))return key
            changed=true
            return 'x:'+currentRestriction(key.slice(2)).toLowerCase()
          })
        }
        const delay = use.removal?.delay ?? use.combat?.delay
        if (delay && !/^Start of your turn after \d+ turn/i.test(delay.when) && delay.when !== 'Indefinitely') {
          delay.when = use.dueWhen = 'Indefinitely'
          delete use.turnsLeft
          changed = true
        }
      }
      for (const effect of state.effects) if (refreshCondition(effect)) changed = true
    }
  }
  if (record.rulesRevision && (changed || historical.has(record.rulesRevision))) record.rulesRevision = corePin.rulesRevision
  return changed
}
