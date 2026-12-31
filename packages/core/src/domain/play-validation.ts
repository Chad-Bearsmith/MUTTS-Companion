import { isConditionAutomation } from './condition-automation.ts'
import { isListPlacement } from './sheet-layout.ts'
import { resetScopes } from './play.ts'
import type { Effect, EntityPlay, Improvement, PaidSkillUse, PlayState, SkillTracker } from './play.ts'
import type { CharacterSheet } from './sheet.ts'
import { isTag, containsOnly, hasShape, isId, isLayoutEntryId, isList, isNamed, isNumberEntry, isObject, isPackLock } from './sheet-validation.ts'

function isPlayEntryId(id: unknown, automatic: unknown) {
  if (automatic !== true) return isId(id)
  return !isId(id) && isLayoutEntryId(id)
}

export function isEffect(value: unknown): value is Effect {
  if (!isObject(value) || !containsOnly(value, ['id', 'name', 'kind', 'source', 'static', 'baseline', 'summonBonus', 'summonDebt', 'current', 'active',
    'catalog', 'target', 'needsTarget', 'variable', 'manualModifier', 'inactivated', 'keepAfterScene', 'automatic', 'eligibility', 'conditionConfirmed', 'noReset', 'stackable', 'layoutList', 'automation', 'startingMagnitude', 'ruleText'])) return false
  if (value.catalog !== undefined) {
    const { catalog } = value
    if (!hasShape(catalog, ['packId', 'contentVersion', 'rulesRevision', 'definitionId'])) return false
    const { definitionId, ...pin } = catalog
    if (!isPackLock(pin) || typeof definitionId !== 'string' || !definitionId.startsWith(`condition.${String(value.kind).toLowerCase()}.`)) return false
  }
  return (value.layoutList === undefined || (value.automatic !== true && isListPlacement(value.layoutList))) &&
    isPlayEntryId(value.id, value.automatic) && isNamed(value.name) && (value.kind === 'Bane' || value.kind === 'Boon') &&
    typeof value.source === 'string' && typeof value.static === 'boolean' &&
    [value.summonBonus,value.summonDebt].every(v => v === undefined || (value.automatic === true &&
      value.kind === 'Bane' && typeof v === 'number' && v >= 0 && Number.isSafeInteger(v))) &&
    isNumberEntry(value.baseline) && (value.static || value.baseline === null) &&
    isNumberEntry(value.current) && value.current !== null && typeof value.active === 'boolean' &&
    (value.automation === undefined || (value.catalog !== undefined && isConditionAutomation(value.automation))) &&
    (value.startingMagnitude === undefined || (value.automation !== undefined && isNumberEntry(value.startingMagnitude) && value.startingMagnitude !== null)) &&
    (value.ruleText === undefined || (value.catalog !== undefined && isNamed(value.ruleText))) &&
    (value.target === undefined || isNamed(value.target)) &&
    (value.needsTarget === undefined || value.needsTarget === true) &&
    (value.variable === undefined || typeof value.variable === 'string') &&
    (value.manualModifier === undefined || typeof value.manualModifier === 'boolean') &&
    (value.inactivated === undefined || (value.kind === 'Boon' && value.inactivated === true)) &&
    (value.keepAfterScene === undefined || typeof value.keepAfterScene === 'boolean') &&
    (value.automatic === undefined || (value.automatic === true && value.static === true)) &&
    (value.noReset === undefined || (value.noReset === true && value.automatic === true)) &&
    (value.conditionConfirmed === undefined || (value.conditionConfirmed === true && value.automatic === true)) &&
    (value.stackable === undefined || (value.stackable === true && value.automatic === true)) &&
    (value.eligibility === undefined || (value.automatic === true && (value.eligibility === 'inactive' || value.eligibility === 'table')))
}

function isTracker(value: unknown): value is SkillTracker {
  if (!isObject(value)) return false
  const keys = ['id', 'name', 'skillId', 'skillName', 'count', 'scope']
  if (isListPlacement(value.layoutList) && value.skillId === null && value.automatic !== true) keys.push('layoutList')
  if (Object.hasOwn(value, 'resetTo')) {
    if (!isNumberEntry(value.resetTo) || value.resetTo === null) return false
    keys.push('resetTo')
  }
  if (Object.hasOwn(value, 'automatic')) {
    if (value.automatic !== true || !isId(value.skillId) || typeof value.resetTo !== 'number' || value.resetTo < 1 ||
      (value.scope !== 'Turn' && value.resetTo > 10) || typeof value.count !== 'number' || value.count > value.resetTo) return false
    keys.push('automatic')
  }
  return hasShape(value, keys) &&
    isPlayEntryId(value.id, value.automatic) && isNamed(value.name) && (value.skillId === null || isId(value.skillId) || value.skillId === 'health' || value.skillId === 'stamina') &&
    typeof value.skillName === 'string' && isNumberEntry(value.count) && value.count !== null &&
    resetScopes.some((scope) => scope === value.scope)
}

function isImprovement(value: unknown): value is Improvement {
  return hasShape(value, ['skillId', 'name', 'status']) &&
    (isId(value.skillId) || value.skillId === 'health' || value.skillId === 'stamina') &&
    isNamed(value.name) && (value.status === 'pending' || value.status === 'resolved')
}

function validRemaining(n: unknown) {
  return n === undefined || typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
}

function isCombatDeclaration(value: unknown): value is NonNullable<PaidSkillUse['combat']> {
  return isObject(value) && containsOnly(value, ['movement','modifiers','cumulative','delays','scheduled','delay','recipientOrder','resolved','remaining','damage','total','tags','unreducable','history','lastFdos','recovery']) &&
    (value.movement===undefined||value.movement===true)&&
    (value.modifiers===undefined || Array.isArray(value.modifiers) && value.modifiers.every(m =>
      hasShape(m,['id','names']) && isId(m.id) && Array.isArray(m.names) && m.names.length<=8 && m.names.every(isNamed))) &&
    (value.cumulative===undefined || Array.isArray(value.cumulative)&&value.cumulative.every(isId))&&
    (value.delays===undefined||isList(value.delays, (d):d is {id:string}=>hasShape(d,['id','turns'])&&isId(d.id)&&typeof d.turns==='number'&&Number.isSafeInteger(d.turns)&&d.turns>0))&&
    (value.scheduled===undefined||isList(value.scheduled, (d):d is {id:string}=>isObject(d)&&containsOnly(d,['id','round','effect','target','name','turnsLeft'])&&validRemaining(d.turnsLeft)&&isId(d.id)&&isNamed(d.target)&&isNamed(d.name)&&isEffect(d.effect)&&typeof d.round==='number'&&Number.isSafeInteger(d.round)&&d.round>0))&&
    (value.delay===undefined||(hasShape(value.delay,['when','deferred','limit'])&&isNamed(value.delay.when)&&
      typeof value.delay.deferred==='boolean'&&typeof value.delay.limit==='number'&&Number.isSafeInteger(value.delay.limit)&&value.delay.limit>0))&&
    (value.recipientOrder===undefined||Array.isArray(value.recipientOrder)&&value.recipientOrder.every(isNamed)) &&
    (value.resolved===undefined||Array.isArray(value.resolved)&&value.resolved.every(r=>isObject(r)&&containsOnly(r,['id','name','summary','opposing','support','fdos','mode','success','failure','link','effects'])&&
      (r.effects===undefined||Array.isArray(r.effects)&&r.effects.every(e=>hasShape(e,['keys','failed'])&&typeof e.failed==='boolean'&&Array.isArray(e.keys)&&e.keys.every(isNamed)))&&
      (r.link===undefined||Number.isSafeInteger(r.link))&&[r.success,r.failure].every(x=>x===undefined||typeof x==='boolean')&&isNamed(r.id)&&isNamed(r.name)&&isNamed(r.summary)&&['apply','miss','table'].includes(String(r.mode))&&[r.opposing,r.support,r.fdos].every(Number.isSafeInteger))) &&
    (value.recovery === undefined || value.recovery === 'recover' || value.recovery === 'resuscitate') &&
    (value.lastFdos === undefined || Number.isSafeInteger(value.lastFdos)) &&
    Array.isArray(value.remaining) && value.remaining.every(isNamed) && new Set(value.remaining).size === value.remaining.length &&
    (value.damage === undefined || isNamed(value.damage)) && (value.total === null || Number.isSafeInteger(value.total)) &&
    typeof value.unreducable === 'boolean' && Array.isArray(value.tags) && value.tags.every(isNamed) &&
    Array.isArray(value.history) && value.history.every(isNamed)
}

function isRemoval(value: unknown): value is NonNullable<PaidSkillUse['removal']> {
  if (!isObject(value) || !containsOnly(value,['label','kind','binding','targets','history','pending','delay']) ||
      !isNamed(value.label) || (value.kind !== undefined && value.kind !== 'Bane' && value.kind !== 'Boon') ||
      (value.binding !== undefined && !isNamed(value.binding)) || !Array.isArray(value.history) || !value.history.every(isNamed) ||
      !Array.isArray(value.targets) || !value.targets.every(isNamed)) return false
  const {delay, pending, targets} = value
  if (delay !== undefined && (!hasShape(delay,['when','deferred','mode','limit']) || !isNamed(delay.when) ||
      typeof delay.deferred !== 'boolean' || typeof delay.mode !== 'string' || !['one','many','all'].includes(delay.mode) ||
      typeof delay.limit !== 'number' || !Number.isSafeInteger(delay.limit) || delay.limit < 1 ||
      (delay.deferred && targets.length > 0))) return false
  if (pending === undefined) return !delay
  return Array.isArray(pending) && pending.every(s => hasShape(s,['target','group','name']) &&
    isNamed(s.name) && isNamed(s.group) && isNamed(s.target) && targets.includes(s.target)) &&
    new Set(pending.map(s=>JSON.stringify([s.target,s.group]))).size === pending.length
}

function isPaidUse(value: unknown): value is PaidSkillUse {
  if (!isObject(value) || !containsOnly(value, ['expertise','table','redirectNames','redirects','removalOutcomes','eventRound','reactionRole','triggerId','eventTags','reactedTo','declared','reactionTrigger','deferredTags','id', 'options', 'range', 'result', 'deploymentSpent', 'combat', 'removal', 'useId', 'sequence', 'round', 'cooldownRound','dueWhen','turnsLeft', 'roll','rollMode', 'paymentReceipt']) ||
      (value.redirectNames!==undefined&&(!Array.isArray(value.redirectNames)||!value.redirectNames.every(r=>
        hasShape(r,['id','name']) && isNamed(r.id) && isNamed(r.name)))) ||
      (value.redirects!==undefined&&(!Array.isArray(value.redirects)||!value.redirects.every(r=>
        hasShape(r,['reaction','from','to']) && isNamed(r.reaction) && isNamed(r.to) &&
        Array.isArray(r.from) && r.from.length && r.from.every(isNamed)))) ||
      (value.removalOutcomes!==undefined&&(!Array.isArray(value.removalOutcomes)||!value.removalOutcomes.every(r=>
        hasShape(r,['target','group','failed','keys']) && isNamed(r.target) && isNamed(r.group) &&
        typeof r.failed==='boolean' && Array.isArray(r.keys) && r.keys.every(isNamed)))) ||
      (value.roll!==undefined&&(!isObject(value.roll)||!containsOnly(value.roll,['raw','die','degrees','choice','receipt','weak','minimal'])||[value.roll.weak,value.roll.minimal].some(v=>v!==undefined&&v!==true)||
        ![value.roll.raw,value.roll.die].every(n=>typeof n==='number'&&Number.isInteger(n)&&n>=1&&n<=100)||
        !Number.isSafeInteger(value.roll.degrees)||typeof value.roll.choice!=='string'||typeof value.roll.receipt!=='string'))||
      (value.rollMode !== undefined && !['Ordinary','Advantage','Disadvantage'].some(mode=>value.rollMode===mode)) ||
      !validRemaining(value.turnsLeft)||
      (value.dueWhen!==undefined&&!isNamed(value.dueWhen))||
      (value.paymentReceipt !== undefined && !isNamed(value.paymentReceipt)) ||
      !isId(value.id) || (value.useId !== undefined && !isId(value.useId)) ||
      ![value.sequence,value.round,value.cooldownRound].every(n => n === undefined || typeof n === 'number' && Number.isSafeInteger(n) && n >= 1) ||
      !isList(value.options, isEffect) ||
      (value.deploymentSpent !== undefined && value.deploymentSpent !== true) ||
      (value.declared!==undefined&&(!Array.isArray(value.declared)||!value.declared.every(isNamed)))||
      (value.eventRound!==undefined&&!Number.isSafeInteger(value.eventRound))||
      (value.reactionRole!==undefined && value.reactionRole!=='Initiator' && value.reactionRole!=='Recipient')||
      (value.triggerId!==undefined&&!isNamed(value.triggerId))||
      (value.eventTags!==undefined&&(!Array.isArray(value.eventTags)||!value.eventTags.every(isNamed)))||
      (value.reactedTo!==undefined&&(!Array.isArray(value.reactedTo)||!value.reactedTo.every(isNamed)))||
      (value.reactionTrigger!==undefined&&(!isObject(value.reactionTrigger)||!containsOnly(value.reactionTrigger,['source','recipients','outcomes','targetlessFailure'])||
        (value.reactionTrigger.targetlessFailure!==undefined && (value.reactionTrigger.targetlessFailure!==true ||
          !Array.isArray(value.reactionTrigger.recipients) || value.reactionTrigger.recipients.length!==0 || !value.reactionTrigger.outcomes))||
        (value.reactionTrigger.outcomes!==undefined&&(!hasShape(value.reactionTrigger.outcomes,['success','failure'])||
          !Array.isArray(value.reactionTrigger.outcomes.success)||!value.reactionTrigger.outcomes.success.every(isNamed)||
          !Array.isArray(value.reactionTrigger.outcomes.failure)||!value.reactionTrigger.outcomes.failure.every(isNamed)))||
        !isNamed(value.reactionTrigger.source)||!Array.isArray(value.reactionTrigger.recipients)||!value.reactionTrigger.recipients.every(isNamed)))||
      (value.deferredTags !== undefined && (!Array.isArray(value.deferredTags)||!value.deferredTags.every(t=>isTag(t)))) ||
      (value.combat !== undefined && !isCombatDeclaration(value.combat)) ||
      (value.removal !== undefined && !isRemoval(value.removal)) ||
      (value.expertise!==undefined && (value.expertise!==true || !value.roll || !value.useId || value.declared?.length || value.removal || value.combat?.remaining.length)) ||
      (value.result === undefined && !value.options.length && !value.combat && !value.removal && !value.expertise) ||
      !['self', 'others', 'any'].some(range => range === value.range)) return false
  if (value.table!==undefined && (value.table!=='single' && value.table!=='multiple' ||
      value.round!==undefined || !value.useId || !value.roll || !!value.result ||
      value.range==='self' || value.triggerId!==undefined || value.eventRound!==undefined ||
      // Companion 202 stored [] when releasing a deferred Remove without recipients.
      (value.declared!==undefined && (value.declared.length || !value.removal || value.removal.delay || value.combat?.delay)) ||
      value.removal?.pending?.length || value.removal?.history.length || value.removalOutcomes?.length ||
      value.combat?.history.length || value.combat?.scheduled?.length ||
      (!value.combat && !value.removal) || value.combat?.remaining.length ||
      value.combat?.resolved?.length || value.removal?.targets.length)) return false
  const result = value.result
  return result === undefined || (isObject(result) && containsOnly(result, ['title', 'detail', 'recipient', 'magnitude']) &&
    isNamed(result.title) && (result.detail === undefined || typeof result.detail === 'string') &&
    (result.recipient === undefined || isNamed(result.recipient)) &&
    (result.magnitude === undefined || (result.magnitude !== null && isNumberEntry(result.magnitude))))
}

function isEntityPlay(value: unknown): value is EntityPlay {
  const fields = ['damage', 'defeated', 'ap', 'defeatThreshold', 'apThreshold', 'effects', 'trackers', 'improvement']
  if(isObject(value)&&value.nextMode!==undefined){
    if(value.nextMode!=='Advantage'&&value.nextMode!=='Disadvantage')return false
    fields.push('nextMode')
  }
  if(isObject(value)&&value.recoveryLocked!==undefined){
    if(value.recoveryLocked!==true||!value.defeated)return false
    fields.push('recoveryLocked')
  }
  if(isObject(value)&&value.compelTurn!==undefined){
    if(!Array.isArray(value.compelTurn)||!value.compelTurn.every(row=>isObject(row)&&
      containsOnly(row,['name','ids','recorded','notice','priorityMet']) && typeof row.name==='string' &&
      (row.priorityMet===undefined||row.priorityMet===true) &&
      (row.notice===undefined||isId(row.notice)) && Array.isArray(row.ids) && row.ids.length>0 &&
      row.ids.every(isNamed) && new Set(row.ids).size===row.ids.length &&
      Array.isArray(row.recorded)&&row.recorded.every(isNamed)))return false
    fields.push('compelTurn')
  }
  if(isObject(value)&&value.applications!==undefined){
    if(!Array.isArray(value.applications)||!value.applications.every(e=>isObject(e)&&
      containsOnly(e,['id','magnitude','damage','success']) && isId(e.id) &&
      typeof e.magnitude==='number' && Number.isSafeInteger(e.magnitude) && e.magnitude>0 &&
      (e.damage===undefined||isNamed(e.damage)) && (e.success===undefined||typeof e.success==='boolean')) ||
      new Set(value.applications.map(e=>e.id)).size!==value.applications.length)return false
    fields.push('applications')
  }
  if (isObject(value) && value.summons !== undefined) {
    if (!Array.isArray(value.summons) || !value.summons.every(isId) || new Set(value.summons).size !== value.summons.length) return false
    fields.push('summons')
  }
  if (isObject(value) && value.flawEvents !== undefined) {
    if (!Array.isArray(value.flawEvents) || !value.flawEvents.every(e => isObject(e) &&
      (e.receipt===undefined || (e.waitFor===undefined && hasShape(e.receipt,['name','before','after']) &&
        isNamed(e.receipt.name) && Number.isSafeInteger(e.receipt.before) && Number.isSafeInteger(e.receipt.after))) &&
      containsOnly(e,['id','tag','receipt','trigger','source','waitFor','outcome','signature']) && (e.signature===undefined||isNamed(e.signature)) && isId(e.id) && isId(e.tag) &&
      isNamed(e.trigger) && isNamed(e.source) && (e.waitFor === undefined ? e.outcome === undefined :
        isId(e.waitFor) && (e.outcome==='success' || e.outcome==='failure'))) ||
      new Set(value.flawEvents.map(e=>e.id)).size !== value.flawEvents.length) return false
    fields.push('flawEvents')
  }
  if (isObject(value) && value.stuntedFreeUses !== undefined) {
    const rows = value.stuntedFreeUses
    if (!Array.isArray(rows) || rows.some(row => !hasShape(row,['skill','spent']) || !isId(row.skill) ||
      typeof row.spent !== 'number' || !Number.isSafeInteger(row.spent) || row.spent < 1) ||
      new Set(rows.map(row => row.skill)).size !== rows.length) return false
    fields.push('stuntedFreeUses')
  }
  if (isObject(value) && value.skillUses !== undefined) fields.push('skillUses')
  return hasShape(value, fields) &&
    (value.skillUses === undefined || (Array.isArray(value.skillUses) && value.skillUses.every(isPaidUse) &&
      new Set(value.skillUses.map(u => u.useId ?? u.id)).size === value.skillUses.length)) &&
    isNumberEntry(value.damage) && value.damage !== null && typeof value.defeated === 'boolean' &&
    isNumberEntry(value.ap) && isNumberEntry(value.defeatThreshold) && isNumberEntry(value.apThreshold) &&
    isList(value.effects, isEffect) && isList(value.trackers, isTracker) &&
    Array.isArray(value.improvement) && value.improvement.every(isImprovement) &&
    new Set(value.improvement.map(({ skillId }) => skillId)).size === value.improvement.length
}

export function isPlayState(value: unknown, sheet: CharacterSheet): value is PlayState {
  const ids = new Set(sheet.skills.filter((skill) => skill.function === 'Independent').map(({ id }) => id))
  const fields = ['startedAt', 'root', 'independent', 'wealth', 'notes']
  if (isObject(value) && typeof value.manualCombat === 'boolean') fields.push('manualCombat')
  if (isObject(value) && typeof value.enemyDamageLocked === 'boolean') fields.push('enemyDamageLocked')
  return hasShape(value, fields) &&
    (value.startedAt === null || (typeof value.startedAt === 'string' && Number.isFinite(Date.parse(value.startedAt)))) &&
    isNumberEntry(value.wealth) && typeof value.notes === 'string' &&
    isEntityPlay(value.root) && value.root.ap !== null &&
    isList(value.independent, (entry): entry is { id: string; state: EntityPlay } =>
      hasShape(entry, ['id', 'state']) && isId(entry.id) && ids.has(entry.id) &&
      isEntityPlay(entry.state) && entry.state.apThreshold === null,
    )
}
