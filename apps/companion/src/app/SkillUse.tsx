import {linked} from '@mutts/core/library/skill-payment'
import {reactionResult,taskOutcome} from '@mutts/core/library/reactions'
import {skillRestriction, frozenBoon} from '@mutts/core/library/passive-conditions'
import {defeatLimit} from '@mutts/core/library/official-play'
import {needsCompulsion} from '@mutts/core/library/compulsion'
import {receiveCondition} from '../library/flaw-events'
import {displayTags} from '@mutts/core/domain/tag-display'
import {ActionButton} from './ActionButton'
import {reactionMode,responsePreview} from '../shared/responses'
import {InterposeOption} from './InterposeOption'
import {declareDelayedInterpose,delayedInterpose,interposePreview} from '../shared/targets'
import {waitingOn,requireResponses,committedResponse} from '../shared/responses'
import {reactionLinks,checkReactions,interposed} from '../shared/targets'
import {useRole} from './useRole'
import {TargetPicker,RoleChoice} from './TargetPicker'
import {waitingForDelay} from '../shared/turn-review'
import {eligibility,reactionEvents} from '../shared/targets'
import {availableTarget} from '../library/combat-targets.ts'
import {playNotice} from './PlayNotice'
import {useRollDraft} from './roll-draft'
import {resolveExpertise,settleUnavailable} from '../library/pending-resolution'
import {Dice,SkillRollFields} from './RollFields'
import {evaluateRoll,recordRoll,marks} from '../library/rolls'
import { ignoreRestrictions, ignoreSummary, skillAvailability } from '@mutts/core/library/skill-availability'
import {currentCooldown} from '../library/skill-use'
import {coreReference} from '../library/core'
import {checkedDraft,makeTag} from '../library/stunting'
import {PendingUses} from './PendingUses'
import { SheetDialog } from './SheetDialog'
import { SheetIcon } from './SheetIcon'
import { PlayNumber } from './PlayNumber'
import { receipt } from '../library/stunting'
import type { PaidSkillUse } from '@mutts/core/domain/play'
import {RemovalChoices} from './RemovalChoices'
import {declareRemoval,declaredTotal,ignoredBanes,removalSettings,type Picks} from '../library/removal-declaration'
import {RemoveEffect} from './RemoveEffect'
import {removalRule} from '../library/removal'
import {Check} from './Check'
import type {EnvironmentalZone} from '../library/environment'
import { availableSkills } from '@mutts/core/library/shared-skills'
import {StuntPanel} from './Stunt'
import {ResolveAttack} from './ResolveAttack'
import {effective,fresh,mayStunt} from '../library/stunting'
import {declaredSkill,damageTags,prepareCombatUse,resolveUse,failDeferred,releaseDelayed,manualDelayNote} from '../library/fdos'
import type {ResolutionInput,Recipient} from '../library/fdos'
import {tagDisplayName} from '@mutts/core/domain/bound-name'
import { SharedCombat } from '../shared/context'
import { targetLimit, skillUseKey } from '../shared/model'
import { useContext, useRef, useState, useEffect } from 'react'
import type { Character } from '@mutts/core/domain/character'
import { effectDisplayName } from '@mutts/core/domain/bound-name'
import { editEntity, emptyPlay, entityPlay } from '@mutts/core/domain/play'
import type { PlayState, SkillResolution } from '@mutts/core/domain/play'
import { emptySheet } from '@mutts/core/domain/sheet'
import type { IndependentSkill, Skill } from '@mutts/core/domain/sheet'
import { conditionTargetKind, resolveSkillTarget, skillTargets } from '@mutts/core/library/automatic-play'
import { applyIncomingModifiers } from '@mutts/core/library/skill-totals'
import { resolveCorePlay } from '../library/core'
import { skillEffectOptions, paymentPools, paySkill, resolveTable, skillRange, replaceUse, paymentOptions } from '../library/skill-use'
import type { ChangePlay } from '../storage/characters'
import { combatSnapshot, listCombat } from '../storage/combat'
import { conditionTargets } from '../library/condition-targets'
import { alphabetical } from './alphabetical'

function SkillResult({ result }: { result?: SkillResolution }) {
  if (!result) return null
  return <div role="status" className="skill-result"><strong>{result.title}</strong>
    {result.detail && <span>{result.detail}</span>}
    {result.recipient && <dl><div><dt>Recipient</dt><dd>{result.recipient}</dd></div>
      <div><dt>Magnitude</dt><dd>{result.magnitude}</dd></div></dl>}
  </div>
}


function recipients(sheet: Character): Recipient[] {
  if(!availableTarget(sheet))return []
  return [{ key: sheet.id, name: sheet.name, sheet }, ...(sheet.sheet?.skills ?? []).flatMap(owner => owner.function === 'Independent' && availableTarget(sheet,owner.id)
    ? [{ key: sheet.id + '/' + owner.id, name: sheet.name + ' · ' + owner.name, sheet, owner }] : [])]
}

interface Props {
  autoOpen?:boolean; required?:boolean; onExit?:()=>void
  resumeId?:string;eventId?:string;eventTargets?:string[];eventRound?:number
  total:number|null
  inTracker:boolean
  review?:'deployment'|'pending'
  reviewIds?:string[]
  liveRoster?:Character[]
  character: Character
  play: PlayState
  owner?: IndependentSkill
  skill: Skill
  onChange: ChangePlay
}

function RedirectHistory({use}:{use:PaidSkillUse}){
  const name=(id:string)=>use.redirectNames?.find(n=>n.id===id)?.name??'Unavailable'
  return <div className="sheet-fields">
    {use.redirects?.map(r=><small key={r.reaction}>{r.from.map(name).join(', ')} → {name(r.to)} · {use.redirectNames?.find(n=>n.id===r.reaction)?.name??'Interpose'}</small>)}
    {use.combat?.resolved?.map(r=>r.opposing||r.support ? <small key={r.id}>
      {r.name} · {[r.opposing?'Opposition −'+r.opposing:'',r.support?'Support +'+r.support:''].filter(Boolean).join(' · ')}
    </small> : null)}
    {use.reactionRole&&<small>Targeted as {use.reactionRole}</small>}
    {!!use.declared?.length&&<details><summary>Targets at Roll</summary>{use.declared.map(name).join(', ')}</details>}
  </div>
}

export function UseReceipt({skill,state,use}:{skill:Skill;state:ReturnType<typeof entityPlay>;use?:PaidSkillUse}) {
  if(!use)return null
  const {last,ready}=skillAvailability(skill,state,undefined,use.cooldownRound)
  return <>
    {use.result&&use.redirects?.length ? <RedirectHistory use={use}/> : null}
    {ready && <small className="sheet-note">Last used in Round {last} · Available in Round {ready}</small>}
    {use.combat?.damage && <small>Declared Damage · {use.combat.damage}</small>}
    {use.combat?.tags.length ? <p className="stunt-receipt sheet-note">Paid Stunt · {use.combat.tags.join(' ')} · Skill Total <strong>{use.combat.total??'—'}</strong></p>:null}
    {use.paymentReceipt&&<small>{use.paymentReceipt} · {use.rollMode}</small>}
    {use.roll&&<small>D100 {use.roll.raw}{use.roll.raw!==use.roll.die?' → '+use.roll.die:''} · {Math.abs(use.roll.degrees)} {use.roll.degrees<0?'DoF':'DoS'}{use.roll.choice&&' · '+use.roll.choice}{use.roll.receipt&&' · '+use.roll.receipt}</small>}
    <SkillResult result={use.result ?? (use.expertise ? {title:use.combat?.delay?'Delayed':'Awaiting Resolution',detail:use.combat?.delay?.when==='Indefinitely'?'':use.combat?.delay?.when} : {title:'Effect Pending',detail:'Cost paid. Resolve when ready.'})}/>
  </>
}

export function SkillUse({ character, play, owner, skill:printed,total,inTracker,onChange,liveRoster,review,reviewIds,resumeId,eventId,eventTargets,eventRound,autoOpen,required,onExit }: Props) {
  const [context,setContext]=useState<'ordinary'|'other-target'>('ordinary')
  const [die,setDie]=useState(''),[critical,pickCritical]=useState('')
  const [rollMode,setRollMode]=useState('Ordinary')
  const [difficulty,setDifficulty]=useState(0)
  const shared = useContext(SharedCombat)
  const [draft,setDraft]=useState(fresh),[expanded,setExpanded]=useState(false),[damageId,setDamageId]=useState('')
  const available=effective(printed,draft)
  const damages=damageTags(available)
  const damage=damages.length===1?damages[0]:damages.find(t=>t.id===damageId)
  const awaitingDamage=damages.length>1&&!damage
  const skill=declaredSkill(available,damage?.id)
  const [selectedUse,selectUse]=useState('')
  const [listing,list]=useState(false)
  const [fromList,setFromList]=useState(false)
  const [allDrafts,saveDrafts]=useRollDraft<Record<string,Record<string,string>>>([character.id,owner?.id,printed.id].join('.'),{})

  const setFdosDrafts=(next:Record<string,string>)=>saveDrafts({...allDrafts,[selectedUse]:next})
  const capacity=targetLimit(skill)
  const [selection, setDeclared] = useState<string[]>([])
  const selfKey = character.id + (owner ? '/' + owner.id : '')
  const [picks,setPicks]=useState<Picks>([])
  const [delay,setDelay]=useState(false),[compulsion,setCompulsion]=useState(''),[later,setLater]=useState(false)
  const {mode,flexible,mandatory}=removalSettings(skill)
  const [open, setOpen] = useState(false)
  const [method, setPayment] = useState('ap')
  const [preferredPool, setPool] = useState('parent')
  const [zones,setZones]=useState<EnvironmentalZone[]>([])
  const [enemies, setEnemies] = useState<Character[]>([])
  const [recipientKey, setRecipient] = useState('')
  const [optionId, setOption] = useState('')
  const [binding, setBinding] = useState('')
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const state = entityPlay(play, owner?.id)
  const uses=state.skillUses?.filter(item=>item.id===skill.id&&!item.result&&(!reviewIds || reviewIds.includes(item.useId??item.id)))??[]
  const pending=uses.find(item=>(item.useId??item.id)===selectedUse)
  const roster = shared?.view.actors ?? (liveRoster ?? enemies)
  const range = pending?.range??skillRange(skill)
  const round=shared?.view.round ?? eventRound ?? (inTracker?(character as Character & {round?:number}).round??1:undefined)
  const [interpose,replaceTarget]=useState(false)
  const [triggerId,triggerChoice]=useState('')
  const participants=open?[character,...roster.filter(r=>r.id!==character.id)]:[]
  const effectiveUse=pending&&interposed(participants,pending,selfKey)
  const links=pending?reactionLinks(participants,pending,selfKey):[]
  // Preserve the local snapshot for concurrent-edit checks. Linked Reactions
  // intentionally update other sheets while the parent remains open.
  const candidateRoster=pending&&!shared&&!links.length?enemies:roster
  const candidates = !open&&!listing?[]:[...recipients(character), ...candidateRoster.filter(row => row.id !== character.id).flatMap(recipients)]
  const response=pending&&round?waitingOn(participants,round,pending.useId,shared?.view.zones??zones):undefined
  const waiting=response || (pending?.useId && committedResponse(participants,pending.useId))
  const events=open&&skill.function==='Reaction'&&!pending?reactionEvents(participants,round,skill,selfKey,true):[]
  const event=events.find(e=>e.id===triggerId)
  const trigger=pending?.reactionTrigger??event?.trigger
  const expertise=printed.function==='Expertise'
  const tracked=!!(inTracker||shared)
  const [combatTask,setCombatTask]=useState(false)
  const inCombat=tracked ? !!shared?.view.turn || !!(inTracker && (character as {current?:boolean}).current!==undefined)
    : !expertise || combatTask
  const {payment,pool,plan,methods,pools}=paymentOptions(skill,play,owner,method,preferredPool,tracked,inCombat,character.sheet)
  const rules=eligibility(pending?.deferredTags ? {...skill,tags:pending.deferredTags} : skill,
    participants,selfKey,payment==='deployment'||review==='deployment',trigger,shared?.view.zones??zones,tracked,{removal:pending?.removal})
  const declared=expertise?[]:rules.automatic&&(shared||inTracker)?rules.expand([]):selection
  const role=useRole(pending?.useId||triggerId,rules,trigger,pending?.eventTags)
  const selectedRole=role.read(range==='self'?[selfKey]:declared)
  const removal=removalRule(skill,declared)
  const delayed=!!mandatory || flexible && delay
  const deferred=!expertise && delayed && later
  const selectCompulsion=pending ? pending.combat?.delay?.deferred && pending.options.some(needsCompulsion)
    : !deferred && skillEffectOptions(skill,[]).some(needsCompulsion)
  const missingCompulsion=!!selectCompulsion&&!compulsion.trim()
  const compulsionField=selectCompulsion&&<label>Compulsion<input value={compulsion} onChange={e=>setCompulsion(e.target.value)}/></label>
  const fdosDrafts={...allDrafts[selectedUse],...(pending?.roll&&{base:String(pending.roll.degrees),weak:pending.roll.weak?'yes':'',minimal:pending.roll.minimal?'yes':'',critical:pending.roll.choice?(pending.roll.degrees>=0?'success':'failure'):''})}

  const turnActor=character as Character&{surprise?:boolean;current?:boolean}
  const deploying=round===1 && !!(shared ? shared.view.turn : inTracker && turnActor.current!==undefined)
  const casterTurn=shared ? shared.view.turn===character.id : turnActor.current===true
  const waitingForTurn=!!pending && (shared?.view.turn || (inTracker && turnActor.current!==undefined)
    ? waitingForDelay(pending,round,turnActor.surprise,casterTurn)
    : tracked && /^start of your turn after/i.test(pending.combat?.delay?.when??pending.removal?.delay?.when??''))
  const last=currentCooldown(state,skill.id)
  const status=skillAvailability(printed,state,round,last)
  const active=skillAvailability(skill,state,round,last)
  const offTurn=expertise && tracked && !!(shared?shared.view.turn:turnActor.current!==undefined) && !casterTurn
  const restriction=offTurn?'Wait until your turn.':skillRestriction(skill,state,coreReference,()=>defeatLimit(character.sheet!,state,owner))
  const proposed=event && responsePreview(event,participants,selfKey,shared?.view.zones??zones,play,owner,active)
  const unmet=proposed ? skill.tags.filter(t=>!proposed.offer.tags.includes(t)&&!active.blockers.includes(t))
    : restriction?ignoreRestrictions(skill,state,()=>defeatLimit(character.sheet!,state,owner)):[]
  const blockers=[...active.blockers,...unmet]
  const blocked=blockers.length>0
  const notice=status.expended?'All Uses expended':[status.depleted?'Charges depleted':'',status.locked?'On cooldown until Round '+status.ready:''].filter(Boolean).join(' · ')
  const label=uses.length?uses.length+' pending '+(uses.length===1?'use':'uses')+' · '+printed.name+(notice?' · '+notice:''):notice?notice+' · '+printed.name:'Use '+printed.name
  const ignore=coreReference.tags.find(tag=>tag.id==='unique.ignore')
  const hasIgnore=skill.tags.some(t=>t.reference?.definitionId==='unique.ignore')
  const [stuntBackup,restoreStunt]=useState<{draft:typeof draft;declared:string[];picks:Picks;ignore:typeof beforeIgnore}>()
  const [beforeIgnore,remember]=useState<{draft:typeof draft; summary:string}>()
  const summary=beforeIgnore?.summary ?? (blocked && (hasIgnore||mayStunt(printed)) ?
    ignoreSummary(printed,blockers,hasIgnore,!!draft.tags.length) : '')
  function cancelStunt(){
    if(stuntBackup){
      setDraft(stuntBackup.draft);setDeclared(stuntBackup.declared);setPicks(stuntBackup.picks);remember(stuntBackup.ignore)
    }
    setExpanded(false)
  }

  function bypass(){
    if(beforeIgnore){setDraft(beforeIgnore.draft);remember(undefined);return}
    if(!ignore)return
    try{
      const tags=hasIgnore?draft.tags:[...draft.tags,makeTag(ignore,{},crypto.randomUUID())]
      setDraft(checkedDraft(printed,{tags,omit:[...draft.omit,...blockers.map(t=>t.id)]}))
      remember({draft,summary});setError('')
    }catch(e){setError(e instanceof Error?e.message:'Cannot ignore these Tags.')}
  }
  const option = pending?.options.find(item => item.id === optionId) ?? pending?.options[0]
  const targetContext=expertise?'ordinary':declared.length ? declared.some(id=>id!==selfKey)?'other-target':'ordinary' : context
  const rollTotal = declaredTotal(total,printed,skill,selfKey,state.effects,deferred?[]:declared,picks,deferred,difficulty,context==='other-target')
  const adjusted=receipt(printed,draft,rollTotal??0)
  const sheet=character.sheet??emptySheet()
  const ignored=[...ignoredBanes(skill,selfKey,state.effects,declared,picks,deferred)]
  const entry={raw:Number(die),mode:rollMode,choice:critical}
  const roll={sheet,entry,base:awaitingDamage||rollTotal===null?null:adjusted.total,ignored}
  const resultRoll=evaluateRoll(entry,roll.base,state,skill,ignored,plan)
  const gm=plan.automatic||!resultRoll.ok
  const {choice,options,degrees}=resultRoll
  const tableTask=expertise&&!tracked
  const loss=resultRoll.lossPool
  const actorPays=!owner || pool==='own'
  const apPreview=inCombat&&<div><dt>Action Points</dt><dd>{payment === 'critical' ? 'No Effort · 0 AP' :
    plan.ownShare !== null ? (plan.ownShare+Number(loss==='own'))+' from '+owner?.name+' · '+(plan.points-plan.ownShare+Number(loss==='parent'))+' from '+character.name :
    plan.ap+' → '+(plan.points<=plan.ap ? plan.ap-plan.points-Number(loss===pool)-(actorPays?plan.defeatLoss:0) : 'Insufficient')}
    {loss && plan.ownShare===null && loss!==pool && <> · −1 AP from {loss==='own'?owner?.name:character.name}</>}
    {plan.defeatLoss>0 && <small> · {plan.points>0 && plan.ownShare===null && actorPays && plan.points+' AP paid · '}
      Defeat clears {plan.defeatLoss} AP{owner && ' from '+owner.name}</small>}</dd></div>
  const ids=tableTask && !delayed ? linked(skill).map(t=>t.id) : []
  const final=tableTask && !delayed && resultRoll.valid
    ? taskOutcome({degrees,choice,weak:ids.includes('restriction.weak'),minimal:ids.includes('restriction.minimal')},[],selfKey).degrees
    : degrees
  const adjustment=final!==degrees ? final+' Final DoS' : ''
  const askGM=!!shared&&!shared.view.gm&&plan.automatic&&resultRoll.crit
  const dieValid=resultRoll.valid&&(!resultRoll.crit||!!choice||askGM)
  function chooseCritical(v:string){pickCritical(v);if(v==='No Effort'&&review!=='deployment')setPayment('critical');else if(payment==='critical')setPayment(review==='deployment'?'deployment':'ap')}
  // Preserve the reviewed snapshot and revision for resolution. Check the live
  // roster for removals while a target picker is open in another tab.
  const targetRows=[...candidates,...(payment!=='deployment'&&removalRule(skill)&&range!=='self'?(shared?.view.zones??zones).filter(z=>z.active&&z.interactible).map(z=>({key:z.id,name:z.name})):[])]
  const declaredOptions=targetRows.filter(t=>!rules.reasons.get(t.key))
  const requireTrigger=tracked && !!round && round>1 && skill.function==='Reaction' && (plan.automatic||reactionMode(participants)!=='Manual')
  const preview=!deferred && rules.canInterpose &&
    interposePreview(participants,triggerId,selfKey,declared,selectedRole)
  const nameOf=(id:string)=>targetRows.find(t=>t.key===id)?.name??'Unavailable'
  const invalidTarget=!expertise&&!deferred && ((tracked&&!declared.length)||declared.some(id=>!declaredOptions.some(t=>t.key===id)))
  const remaining = shared?.view.actors.find(row => row.id === character.id)?.targets[skillUseKey(skill.id, owner?.id,pending?.useId)] ?? []
  const choices = !open || !pending ? [] : candidates.filter(row => !shared || remaining.includes(row.key))
    .filter(row => pending?.range === 'self' ? row.key === selfKey : pending?.range !== 'others' || row.key !== selfKey)
  const preferred = option?.kind === 'Bane' ? choices.find(row => row.sheet.id !== character.id) : choices.find(row => row.key === selfKey)
  const key = (choices.some(c => c.key === recipientKey) || !tracked&&recipientKey === 'table' ? recipientKey : '') || preferred?.key || (pending?.range === 'self' ? selfKey : tracked ? choices[0]?.key??'' : 'table')
  const target = choices.find(row => row.key === key)
  const table = !tracked && key === 'table'
  const targetSkills = target ? skillTargets(availableSkills(target.sheet.sheet?.skills ?? [], target.owner), target.owner) : []
  const coreTarget = conditionTargetKind(option?.catalog?.definitionId)
  const automation = option?.automation
  const targetKind = option?.target?undefined:coreTarget || (automation && !automation.incoming && automation.target !== 'all' ? automation.target : undefined)
  const targets = conditionTargets(targetSkills, automation, coreTarget)
  const definitionId = skill.tags.find(tag => tag.id === option?.id)?.reference?.definitionId
  const bound = option?.variable && resolveSkillTarget(option.variable, targets, definitionId)
  const selected = targets.find(t => t.id === (bound || binding))
  const needsVariable = !targetKind && option?.name.includes(' X') && !option.variable
  const valid = (!needsVariable || !!binding.trim()) && Number.isSafeInteger(Number(amount)) && Number(amount) > 0 && !!target && (!targetKind || !!selected)
  async function commit(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try { await action() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save this Skill use.') }
    finally { lock.current = false; setBusy(false) }
  }
  function choose(use?:PaidSkillUse){
    selectDeferred([])
    replaceTarget(false)
    if(!use){setDie('');chooseCritical('')}
    setFromList(!!use && (!reviewIds || uses.length>1))
    selectUse(use?(use.useId??use.id):'')
    list(false);setOpen(true);setError('')
  }
  function cancel(){
    if(onExit){onExit();return}
    setOpen(false)
    if(uses.length && (!reviewIds || uses.length>1))list(true)
  }
  const started=useRef(false)
  useEffect(()=>{
    if(autoOpen&&!started.current){started.current=true;start()}
  })
  function start() {
    void commit(async () => {
      const {actors:rows,zones:availableZones=[]}:{actors:Character[];zones?:EnvironmentalZone[]}=shared?.view ?? (inTracker ? await combatSnapshot() : {actors:[],zones:[]})
      setCombatTask(false)
      let hasPending=uses.length>0
      if(!shared){
        setZones(availableZones)
        const cleaned=settleUnavailable(play,[character,...rows.filter(r=>r.id!==character.id)],availableZones,character.id)
        if(cleaned!==play){
          await onChange(()=>cleaned,character.revision)
          hasPending=!!entityPlay(cleaned,owner?.id).skillUses?.some(u=>u.id===skill.id&&!u.result)
        }
      }
      replaceTarget(false);triggerChoice(eventId??'');setDie('');pickCritical('');setDifficulty(0);setContext('ordinary');setRollMode('Ordinary')
      setPicks([]);setDelay(false);setCompulsion('');setLater(false)
      setDraft(fresh());setExpanded(false);setDamageId('')
      setDeclared(skillRange(printed) === 'self' ? [selfKey] : eventTargets??[])
      setEnemies(alphabetical(rows, row => row.name))
      setPool(paymentPools(owner).find(key => key === 'own' && play.root.defeated) ?? paymentPools(owner)[0] ?? '')
      setPayment(review==='deployment'?'deployment':plan.free && state.trackers.some(t => t.automatic && t.skillId === skill.id && t.scope === 'Turn' && t.count > 0) ? 'free' : 'ap')
      setAmount('')
      remember(undefined);selectUse('');setFromList(false)
      setBinding('')
      setOption('')
      setRecipient('')
      const resumed=resumeId?uses.find(u=>u.useId===resumeId):eventId&&uses.find(u=>u.triggerId===eventId)
      if(resumed)choose(resumed)
      else if(review==='pending'&&uses.length===1)choose(uses[0])
      else if(hasPending&&!eventId){setOpen(false);list(true)}else setOpen(true)
    })
  }
  function pay() {
    void commit(async () => {
      if(deploying && review!=='deployment')throw new Error('Wait until Deployment ends.')
      if(restriction)throw new Error(restriction)
      if(blocked||status.expended)throw new Error(notice)
      let liveActors=participants
      let liveRules=rules
      let liveZones=shared?.view.zones??zones
      if(!shared && inTracker && (triggerId || removalRule(skill))){
        const {actors,zones:areas}=await combatSnapshot()
        const event=triggerId?reactionEvents(actors,round,skill,selfKey).find(e=>e.id===triggerId):undefined
        if(triggerId&&!event)throw new Error('This trigger has changed.')
        setZones(areas)
        liveActors=actors
        liveZones=areas
        liveRules=eligibility(skill,actors,selfKey,payment==='deployment',event?.trigger,areas)
      }
      if(requireTrigger&&!triggerId||triggerId&&!trigger)throw new Error('Review the trigger event.')
      if(invalidTarget)throw new Error('A target left combat. Review the targets again.')
      const useId=crypto.randomUUID()
      const chosen=expertise||deferred?[]:range==='self'?[selfKey]:declared
      const issue=liveRules.triggerProblem||!expertise&&!deferred&&(inTracker||shared||chosen.length)&&liveRules.problem(chosen,tracked)
      if(triggerId&&!deferred&&!chosen.length)throw new Error('Choose a trigger participant.')
      if(issue)throw new Error(issue)
      const reactionRole=expertise?undefined:liveRules.roleFor(chosen,selectedRole)
      const swap=!deferred && liveRules.canInterpose && !!interposePreview(liveActors,triggerId,selfKey,chosen,reactionRole)
      if(interpose && !swap)throw new Error('Review Interpose.')
      const redirect=liveRules.automatic?swap:interpose
      const timing=delayed?{when:mandatory||'Indefinitely',deferred}:undefined
      const selected=picks.filter(p=>chosen.includes(p.target))
      const removal=declareRemoval(skill,chosen,selected,timing,capacity,[character,...roster],liveZones)
      const waiting=removal?.delay || removal?.pending?.length
      const prepared=prepareCombatUse(printed,draft,damage?.id??'',rollTotal,chosen,liveZones.map(zone=>zone.id),timing,capacity)
      if(shared)await shared.send({type:'combat-pay',reactionRole,compulsion,interpose:redirect,triggerId:triggerId||undefined,entry,useId,rollMode,difficulty,otherTarget:targetContext==='other-target',assistedRemove:true,picks:selected,timing,id:character.id,owner:owner?.id,skill:skill.id,payment,pool,stunt:draft,damageId:damage?.id??'',targets:chosen})
      else {
        let table=false
        await onChange(current=>{
          const next=paySkill(current,prepared.skill,owner,payment,pool,prepared.combat,removal,useId,round,rollMode,roll,chosen,trigger,triggerId,redirect,compulsion,reactionRole,!inCombat)
          table=!!entityPlay(next,owner?.id).skillUses?.some(u=>u.useId===useId && u.table)
          return next
        },character.revision)
        if(table){selectUse(useId);return}
      }
      if(askGM || expertise && tracked && !prepared.combat?.delay){setOpen(false);return}
      if(!waiting&&!prepared.combat?.delay&&!prepared.combat?.remaining.length){
        playNotice(printed.name,resultRoll.tag,Math.abs(degrees)+(degrees<0?' DoF':' DoS'),choice,recordRoll(play,sheet,resultRoll,skill,owner).receipt)
        setOpen(false)
      }else selectUse(useId)
    })
  }
  function finishExpertise(){
    void commit(async()=>{
      const timing=delayed?{when:mandatory||'Indefinitely',deferred:false}:undefined
      const prepared=prepareCombatUse(printed,draft,damage?.id??'',rollTotal,[],[],timing)
      const useId=crypto.randomUUID()
      await onChange(current=>paySkill(current,prepared.skill,owner,payment,pool,
        prepared.combat,undefined,useId,undefined,rollMode,roll,[],undefined,undefined,false,undefined,undefined,!inCombat),character.revision)
      playNotice(skill.name,resultRoll.tag,adjustment,choice,recordRoll(play,sheet,resultRoll,skill,owner).receipt)
      setOpen(false)
    })
  }
  function finishCombat(input:ResolutionInput){
    if(!effectiveUse?.combat)return
    const paid=effectiveUse
    void commit(async()=>{
      if(shared)await shared.send({type:'combat-resolve',useId:paid.useId,id:character.id,owner:owner?.id,skill:skill.id,input})
      else{
        if(inTracker){
          const {actors,zones:areas}=await combatSnapshot()
          requireResponses(actors,round!,paid.useId,areas)
          checkReactions(actors,paid,selfKey,input)
        }
        const recipient=candidates.find(row=>row.key===input.target)
        const {apply,acknowledge,destination}=resolveUse(paid,recipient,selfKey,input,round,turnActor.surprise)
        const external=apply&&recipient&&recipient.sheet.id!==character.id?{id:recipient.sheet.id,owner:recipient.owner?.id,revision:recipient.sheet.revision,destination,change:apply}:undefined
        await onChange(p=>acknowledge(apply&&!external?apply(p):p,owner?.id),character.revision,external??(destination?{id:character.id,owner:recipient?.owner?.id,destination,relocateOnly:true}:undefined))
        if(inTracker)setEnemies(alphabetical(await listCombat(),row=>row.name))
      }
      if(paid.combat!.remaining.length===1)setOpen(false)
    })
  }
  function finish(mode: 'apply' | 'table' | 'miss') {
    if (!pending || !option) return
    void commit(async () => {
      if (shared) {
        await shared.send({type:'resolve', useId:pending.useId,id:character.id, owner:owner?.id, skill:skill.id, mode,
          target:key, option:option.id, amount:Number(amount), binding})
        if (mode === 'apply' && remaining.length > 1) { setRecipient(''); setBinding(''); setAmount('') }
        else setOpen(false)
        return
      }
      let result: SkillResolution = { title: mode === 'miss' ? 'No Effect' : 'Resolved at the Table', detail: 'Cost paid.' }
      let apply: ((p: PlayState) => PlayState) | undefined
      if (mode === 'apply') {
        if (!target || !valid) return
        const targetPlay = target.sheet.id === character.id ? play : resolveCorePlay(target.sheet.play ?? emptyPlay(), target.sheet.sheet ?? emptySheet())
        const effect = applyIncomingModifiers({ ...option, id: crypto.randomUUID(), current: Number(amount),
          ...(option.automation?.basis === 'starting' && { startingMagnitude: Number(amount) }),
          ...(needsVariable && { variable: binding.trim() }),
          ...(targetKind && selected && { target: selected.id, variable: selected.label }) }, entityPlay(targetPlay, target.owner?.id).effects)
        if(frozenBoon(effect,entityPlay(target.sheet.play!,target.owner?.id).effects))effect.current=0
        apply = current => editEntity(current, target.owner?.id, s => receiveCondition(target.sheet.sheet!,s,target.owner?.id,effect))
        result = { title: effectDisplayName(effect) + (effect.current ? ' Applied' : ' Prevented'), recipient: target.name, magnitude: effect.current }
      }
      const external = apply && target && target.sheet.id !== character.id
        ? { id: target.sheet.id, owner: target.owner?.id, revision: target.sheet.revision, change: apply } : undefined
      await onChange(current => {
        const saved = entityPlay(current, owner?.id).skillUses?.find(item => item.id === skill.id && item.useId===pending.useId)
        if (!saved || saved.result) throw new Error('This Skill use has already been resolved.')
        const updated = apply && !external ? apply(current) : current
        return editEntity(updated, owner?.id, s => replaceUse(s, { ...saved, options: [], result }))
      }, character.revision, external)
      setOpen(false)
    })
  }
  function recordTable(outcome:'Success'|'Failure'|'Mixed'){
    const uid=pending?.useId
    if(!uid || tracked)return
    void commit(async()=>{
      await onChange(p=>editEntity(p,owner?.id,s=>resolveTable(s,uid,outcome)),character.revision)
      setOpen(false)
    })
  }
  function finishTask(){
    if(!pending?.expertise || waiting)return
    void commit(async()=>{
      if(shared)await shared.send({type:'resolve',mode:'table',id:character.id,owner:owner?.id,skill:pending.id,useId:pending.useId,target:'',option:'',amount:0,binding:''})
      else {
        const {actors,zones:areas}=await combatSnapshot()
        if(round && (waitingOn(actors,round,pending.useId,areas) || committedResponse(actors,pending.useId!)))throw new Error('Awaiting Reaction')
        const resolved=resolveExpertise(pending,actors,selfKey)
        await onChange(p=>editEntity(p,owner?.id,s=>replaceUse(s,resolved)),character.revision)
      }
      setOpen(false)
    })
  }
  const delayInfo=pending?.combat?.delay
  const impossible=tracked&&delayInfo?.deferred&&skill.function!=='Expertise'&&!rules.hasEligible
  const [deferredTargets,selectDeferred]=useState<string[]>([])
  const releaseTargets=expertise||impossible?[]:range==='self'?[selfKey]:rules.automatic?rules.expand([]):deferredTargets
  const releaseRole=!expertise&&delayInfo?.deferred?role.read(releaseTargets):undefined
  const releasing=expertise && pending?.roll && pending.useId ? {...pending,expertise:true as const,declared:undefined} : pending&&releaseRole?{...pending,reactionRole:releaseRole}:pending
  const releasePreview=releasing&&delayedInterpose(participants,releasing,selfKey,releaseTargets)
  function release(){
    if(!pending||!releasing||!delayInfo||waitingForTurn)return
    const targets=releaseTargets
    void commit(async()=>{
      const issue=!impossible&&!expertise&&delayInfo.deferred&&rules.problem(targets,tracked)
      if(issue)throw new Error(issue)
      const swap=!!releasePreview && (rules.automatic||interpose)
      const declaration=swap&&!shared?declareDelayedInterpose(await listCombat(),releasing,selfKey,targets):releasing
      const released=impossible?failDeferred(pending,round):releaseDelayed(declaration,selfKey,targets,candidates,round,compulsion)
      const next=released.expertise&&!tracked?resolveExpertise(released,[],selfKey):released
      if(shared)await shared.send({type:'release-delay',reactionRole:releaseRole,interpose:swap,compulsion,id:character.id,owner:owner?.id,skill:pending.id,useId:pending.useId,targets})
      else {
        await onChange(p=>editEntity(p,owner?.id,s=>replaceUse(s,next)),character.revision)
      }
      selectDeferred([])
      if(expertise || next.result)setOpen(false)
    })
  }
  const button = (label: string, action: () => void, primary = false, disabled = false) =>
    <button type="button" className={primary ? 'primary-button' : 'secondary-button'} disabled={busy || disabled} onClick={action}>{label}</button>
  return <>
    {autoOpen?null:resumeId?<ActionButton icon="Popout" label={'Resolve '+printed.name} onClick={start} disabled={busy}/>:review?button(review==='deployment'?'Use':'Resolve',start,review==='deployment'):<button type="button" className={'primary-button skill-use-trigger'+(status.expended||status.depleted?' empty':status.locked?' cooling':'')}
      aria-label={label} title={label} disabled={busy||(deploying||offTurn||status.expended)&&!uses.length} onClick={start} aria-haspopup="dialog">
      <SheetIcon name={status.expended?'Expended':status.depleted?'Depleted':status.locked?'Cooldown':'Die'}/>
      {status.locked&&!status.depleted&&!status.expended&&status.ready}
      {!!uses.length&&<span aria-hidden="true" className="pending-count">{uses.length}</span>}
    </button>}
    {listing&&<PendingUses reviewOnly={!!reviewIds} timing={round && (shared?.view.turn || inTracker && turnActor.current!==undefined)
      ? {round,surprise:turnActor.surprise,casterTurn}:undefined} caption={(owner?.name??character.name)+' · '+printed.name} uses={uses}
      drafts={allDrafts} names={new Map([...candidates.map(t=>[t.key,t.name] as const),...(shared?.view.zones??zones).map(z=>[z.id,z.name] as const)])} notice={notice} spent={deploying||offTurn||status.expended}
      busy={busy} choose={choose} close={()=>list(false)}/>}
    {!open && error && <p role="alert">{error}</p>}
    {open && <SheetDialog title={skill.name} caption={(owner?.name??character.name)+' · '+(pending?[pending.round && 'Round '+pending.round,'Use '+(pending.sequence??1)].filter(Boolean).join(' · '):skill.function+' Skill')}
      onClose={()=>{setOpen(false);onExit?.()}} required={required} busy={busy}>
    <section className="sheet-fields skill-use" aria-label={'Use ' + skill.name}>
    {pending && <div className="paid-receipt"><strong>✓ {pending.paymentReceipt??'Cost Paid'}</strong>
      <small>{[pending.rollMode,pending.combat?.total!=null?'Skill Total '+pending.combat.total:'',pending.combat?.damage].filter(Boolean).join(' · ')}</small></div>}
    {pending?.roll&&<div className="roll-receipt"><div className="roll-pair"><b>D100 {pending.roll.raw}{pending.roll.raw!==pending.roll.die?' → '+pending.roll.die:''}</b><b>{Math.abs(pending.roll.degrees)} {pending.roll.degrees<0?'DoF':'DoS'}</b></div>
      {pending.roll.choice&&<small>{pending.roll.choice}</small>}{pending.roll.receipt&&<small className="good">✓ {pending.roll.receipt}</small>}</div>}
    {effectiveUse?.redirects?.map(r=>{
      const guard=links.find(l=>l.useId===r.reaction)
      const outcome=guard && reactionResult(guard,r.to)
      return <div key={r.reaction} className="reaction-hold redirected">
        <b>{nameOf(r.to)} · Interposed for {r.from.map(nameOf).join(', ')}</b>
        {guard&&<small>{guard.label.slice(guard.label.indexOf(' · ')+3)}{outcome&&!guard.pending?' · '+outcome.value+' FDoS':''}</small>}
      </div>
    })}
    {waiting?(<div role="status" className="reaction-hold">Awaiting Reaction</div>):selectedUse&&!pending?<p role="status">This use is no longer pending.</p>:waitingForTurn?<p>Delayed Skill · Waiting for the declared turn.</p>:delayInfo?<div className="target-step"><b>Delayed Skill</b>{delayInfo.when!=='Indefinitely' && <small>{delayInfo.when}</small>}
      {impossible?<><small>No eligible targets.</small>{button('Record Failure',release,true)}</>:<>
      {compulsionField}
      {!expertise&&delayInfo.deferred&&range!=='self'&&<TargetPicker role={role} trigger={trigger} oppose={skill.tags.some(t=>t.category==='Opposition')} table={!tracked} caption={skill.name} rows={candidates} rules={rules} busy={busy}
        value={releaseTargets} change={ids=>{replaceTarget(false);selectDeferred(ids)}}/>}
      {!expertise&&delayInfo.deferred&&<RoleChoice role={role} ids={releaseTargets} nameOf={nameOf} interpose={interpose} disabled={busy}/>}
      {releasePreview&&<InterposeOption automatic={rules.automatic} preview={releasePreview} interpose={interpose} replaceTarget={replaceTarget} nameOf={nameOf} guard={owner?.name??character.name}/>}
      {button('Release Skill',release,true,missingCompulsion||tracked&&!expertise&&delayInfo.deferred&&range!=='self'&&!rules.automatic&&!deferredTargets.length)}</>}</div>:pending?.expertise ? reactionMode(participants)==='Guided' ? <small>Awaiting Reaction</small> : button('Resolve Roll',finishTask,true) :pending?.table&&!pending.removal?.delay ? <section className="sheet-fields" aria-label="Manual Resolution">
        <strong>Manual Resolution</strong>
        {tracked?<small>Return to the original sheet to resolve this table roll.</small>:<>
          <small>Resolve the effects at the table.</small>
          {pending.combat?.delays?.map(d=><small key={d.id}>{pending.options.find(o=>o.id===d.id)?.name} · {manualDelayNote(d.turns)}</small>)}
          <div className="condition-actions pending-footer">
            {button('Failure',()=>recordTable('Failure'))}
            {pending.table==='multiple'&&button('Mixed',()=>recordTable('Mixed'))}
            {button('Success',()=>recordTable('Success'),true)}
          </div>
        </>}
      </section>:pending?.removal ? <RemoveEffect participants={participants} guard={owner?.name??character.name} manual={!tracked||reactionMode(participants)==='Manual'} round={round} links={links} rules={rules} key={selectedUse} drafts={fdosDrafts} setDrafts={setFdosDrafts} use={pending} people={candidates} zones={shared?.view.zones??zones} actor={character.id} self={selfKey} revision={character.revision} owner={owner?.id} onChange={onChange} busy={busy} commit={commit} onDone={finished=>{if(finished)setOpen(false);else if(!shared&&inTracker)void combatSnapshot().then(({actors:enemies,zones})=>{setEnemies(enemies);setZones(zones)})}}/> : pending?.combat?.remaining.length ? <ResolveAttack manual={!tracked||reactionMode(participants)==='Manual'} links={links} areas={shared?.view.zones??zones} key={selectedUse} drafts={fdosDrafts} setDrafts={setFdosDrafts} paid={effectiveUse!} candidates={candidates} self={selfKey} onApply={finishCombat} onCancel={required?undefined:()=>setOpen(false)} busy={busy}/> : pending && option ? <>
      <h4>{effectDisplayName(option)}</h4>
      {pending.options.length > 1 && <label>Effect<select value={option.id} onChange={e => { setOption(e.target.value); setBinding(''); setRecipient('') }}>
        {pending.options.map(item => <option key={item.id} value={item.id}>{effectDisplayName(item)}</option>)}</select></label>}
      {pending.range === 'self' && (!shared || remaining.length > 0) ? <dl className="skill-use-terms"><div><dt>Recipient</dt><dd>{target?.name} · Self</dd></div></dl> :
        <label>Recipient<select value={key} onChange={e => { setRecipient(e.target.value); setBinding('') }}>
          {choices.map(row => <option key={row.key} value={row.key}>{row.name}</option>)}{!tracked&&<option value="table">At the Table</option>}</select></label>}
      {!table && targetKind && (bound ? <dl className="skill-use-terms"><div><dt>Affected Skills</dt><dd>{selected?.affected.join(' & ') || selected?.label}</dd></div></dl> :
        <label>Affected Skill{targetKind !== 'skill' && ' or Tag'}<select value={binding} onChange={e => setBinding(e.target.value)}>
          <option value="">Choose…</option>{targets.map(t => <option key={t.id} value={t.id}>{t.label} · {t.detail}</option>)}</select></label>)}
      {!table && needsVariable && <label>Variable X<input value={binding} onChange={e => setBinding(e.target.value)} /></label>}
      {!table && <label>Magnitude<input type="number" min="1" step="1" inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} /></label>}
      <div className="condition-actions">{button(table ? 'Confirm' : 'Apply ' + option.kind, () => finish(table ? 'table' : 'apply'), true, !table && !valid)}
        </div>
    </> : <>
      <div className="tag-chips"><small className="function-tag">{skill.function}</small>
        {displayTags(available).map(t=><small key={t.id} className={draft.tags.includes(t)?'stunted':''}>{tagDisplayName(t)}</small>)}</div>
      <SkillRollFields combat={tableTask && <div className="expertise-combat">
          <Check label="In Combat" caption="In Combat" checked={combatTask} onChange={setCombatTask}/>
          <small>· {inCombat ? plan.points : paymentOptions(skill,play,owner,method,preferredPool,false,true).plan.points} AP</small>
        </div>} targetless={expertise} roll={resultRoll} context={targetContext} onContext={setContext}
        fixed={deferred?'Deferred Targets':declared.length?(targetContext==='ordinary'?'Self':'Other Target'):undefined}
        onMode={value=>{setRollMode(value);chooseCritical('')}}/>
      <PlayNumber wholeInput label="Difficulty Modifier" value={difficulty} min={-Number.MAX_SAFE_INTEGER} onChange={v=>{setDifficulty(v);chooseCritical('')}} onStep={delta=>{setDifficulty(difficulty+delta);chooseCritical('')}}/>
      {damages.length>1&&<section>
        <div className="roll-pair"><b>Choose Damage</b><small>Select One Before Rolling</small></div>
        <div className="damage-choices" role="group" aria-label="Choose Damage">
          {damages.map(t=><button key={t.id} type="button" className="secondary-button"
            aria-pressed={damage?.id===t.id} onClick={()=>{if(damage?.id!==t.id){setDamageId(t.id);chooseCritical('')}}}>
            {tagDisplayName(t)}{draft.tags.includes(t)&&<small>Stunted</small>}
          </button>)}
        </div>
      </section>}
      {mayStunt(printed)&&total!==null&&<><div className="roll-pair"><b>Skill Stunting</b>{button('Choose Stunt Tags…',()=>{restoreStunt({draft,declared,picks,ignore:beforeIgnore});setExpanded(true)})}</div>
        {expanded&&<SheetDialog title="Skill Stunting" caption={skill.name} onClose={cancelStunt}><StuntPanel original={printed} draft={draft} base={rollTotal??total} change={next=>{
          remember(undefined);setDraft(next);setPicks([]);chooseCritical('')
          const changed=effective(printed,next),range=skillRange(changed)
          setDeclared(prior=>(range==='self'?[selfKey]:prior.filter(k=>range!=='others'||k!==selfKey)).slice(0,targetLimit(changed)))
        }}/>
          <div className="condition-actions pending-footer">{button('Cancel',cancelStunt)}{button('Done',()=>setExpanded(false),true)}</div>
        </SheetDialog>}</>}
      {(blocked||beforeIgnore)&&<div className="roll-pair availability-warning">
        <span><b>{beforeIgnore?'Ignored for this use':unmet.length?'Requires Ignore':notice}</b>{summary&&<small>{summary}</small>}</span>
        {(beforeIgnore||hasIgnore||mayStunt(printed))&&<button type="button" className="secondary-button" onClick={bypass}>
          {beforeIgnore?'Undo':!hasIgnore?'Stunt Ignore':unmet.length?'Ignore Restrictions':active.locked&&active.depleted?'Ignore Both':active.locked?'Ignore Cooldown':'Ignore Charges'}
        </button>}
      </div>}
      <details><summary>Roll Modifiers</summary>
        <div className="roll-pair">Skill Total <b>{total??'—'}</b></div>
        <div className="roll-pair">Target and Tag adjustments <b>{(rollTotal??0)-(total??0)-difficulty}</b></div>
        <div className="roll-pair">Difficulty <b>{difficulty}</b></div>
        <div className="roll-pair">Skill Stunting <b>{-adjusted.penalty-adjusted.ignored}</b></div>
      </details>
      <div className="roll-pair roll-total">Adjusted Skill Total <strong>{awaitingDamage||total===null?'—':adjusted.total}</strong></div>
      <div className={removal?'removal-targets':'skill-use-inline'}>
      {flexible && !mandatory && <label>Resolve<select value={delay?'later':'now'} onChange={e=>setDelay(e.target.value==='later')}><option value="now">Immediately</option><option value="later">Delay</option></select></label>}
      {delayed && <>
        {mandatory&&<small>{mandatory}</small>}
        {!expertise&&<label>Targets &amp; Selections<select value={later?'later':'now'} onChange={e=>{replaceTarget(false);setLater(e.target.value==='later')}}><option value="now">On Use</option><option value="later">On Resolution</option></select></label>}
        {deferred && <small>Count targeting and selection penalties now. Ignore their bonuses. Later choices can’t cancel roll penalties or Disadvantage.</small>}
      </>}
      {compulsionField}
      {eventId ? <small>Responding to <b>{events.find(e=>e.id===triggerId)?.label}</b></small> :
        (events.length>0||requireTrigger||!!triggerId)&&<label>Trigger<select value={triggerId} onChange={e=>{
        replaceTarget(false);triggerChoice(e.target.value);setPicks([]);setDeclared(range==='self'?[selfKey]:[])
      }}><option value="">{requireTrigger?'Choose a trigger':'Manual Trigger'}</option>
        {triggerId&&!trigger&&<option value={triggerId} disabled>Unavailable</option>}
        {events.map(e=><option key={e.id} value={e.id}>{e.label}</option>)}
      </select></label>}
      {!expertise&&!deferred && <div className="target-step">
        {range==='self'?<div className="roll-pair"><b>Targets</b><small>{owner?.name??character.name}</small></div>:
          <TargetPicker role={role} trigger={trigger} oppose={skill.tags.some(t=>t.category==='Opposition')} table={!tracked} caption={skill.name} rows={targetRows} rules={rules} value={declared} busy={busy}
            change={ids=>{setPicks(picks.filter(p=>ids.includes(p.target)));replaceTarget(false);setDeclared(ids)}}/>}
      </div>}
      {!expertise&&!deferred&&<RoleChoice role={role} ids={range==='self'?[selfKey]:declared} nameOf={nameOf} interpose={interpose} disabled={busy}/>}
      {preview&&<InterposeOption automatic={rules.automatic} preview={preview} interpose={interpose} replaceTarget={replaceTarget} nameOf={nameOf} guard={owner?.name??character.name}/>}
      {removal && !deferred && <RemovalChoices rule={removal} mode={mode} actors={[character,...roster]} zones={shared?.view.zones??zones} picks={picks} onPick={setPicks}/>}
      </div>
      <>{state.effects.some(e=>e.needsTarget) && <small>Choose the target for Fortune or Misfortune in Effects before using it.</small>}
      <Dice disabled={missingCompulsion} r={resultRoll} showReason={!resultRoll.reason} who={skill.name} change={v=>{setDie(v);chooseCritical('')}} description={Math.abs(degrees)+' '+(degrees<0?'DoF':'DoS')+(adjustment?' · '+adjustment:'')} mark={marks(sheet,state,skill)}/>
      {askGM?<strong>Awaiting GM Choice</strong>:resultRoll.crit&&<label>{resultRoll.tag} · {gm?'GM':'Player'}<select aria-label="Critical Outcome" value={choice} onChange={e=>chooseCritical(e.target.value)}><option value="">{gm?'Awaiting GM Choice':'Choose an Outcome…'}</option>{options.map(o=><option key={o}>{o}</option>)}</select></label>}</>
      {restriction&&<p className="sheet-note" role="status">{restriction}</p>}
      <div className="removal-cost">
      {inCombat&&<>
      {!tableTask&&<h4>Cost</h4>}
      {methods.length>1&&payment!=='critical'&&review!=='deployment'?
        <label>Payment<select value={payment} onChange={e=>setPayment(e.target.value)}>
          {methods.map(m=><option key={m} value={m}>{m==='ap'?'Action Points':m==='free'?'Free Use':'End of Deployment Round'}</option>)}
        </select></label>:
        payment!=='ap'&&<small>{payment==='free'?'Free Use':payment==='deployment'?'End of Deployment Round':'No Effort'}</small>}
      {pools.length>1?<label>AP Pool<select value={pool} onChange={e=>setPool(e.target.value)}>
        {pools.map(p=><option key={p} value={p}>{p==='parent'?character.name:p==='own'?owner?.name:'Split Between Both'}</option>)}
      </select></label>:owner&&pools.length===1&&plan.ownShare===null&&<small>AP Pool · {pool==='own'?owner.name:character.name}</small>}
      {plan.ownShare!==null&&plan.split&&plan.split.min!==plan.split.max&&payment==='ap'&&
        <label>AP from {owner?.name}<input type="number" min={plan.split.min} max={plan.split.max} value={plan.ownShare} onChange={e=>setPool('split/'+e.target.value)}/></label>}
      </>}
      {(inCombat || !!plan.boons.length || !!plan.counters.length || !!plan.damage) &&
      <dl className="skill-use-terms">{!tableTask&&apPreview}
        {plan.boons.map(b => <div key={b.name}><dt>{b.name || 'Choose a Boon'}</dt><dd>{b.magnitude} → {b.cost > b.magnitude ? 'Insufficient' : b.after}</dd></div>)}
        {plan.counters.map(c => <div key={c.label}><dt>{c.label}</dt><dd>{c.count} → {Math.max(0, c.count - 1)}</dd></div>)}
        {!!plan.damage && <div><dt>Damage Value</dt><dd>{state.damage} → {state.damage + plan.damage}</dd></div>}
        {tableTask&&apPreview}</dl>}
      {!round && !!plan.manual.length && <p className="sheet-note">Track at the table · {plan.manual.join(', ')}</p>}
      {!restriction&&!plan.available&&<p className="sheet-note">This payment is unavailable.</p>}
      {tableTask?button(delayed?'Delay Skill':'Done',finishExpertise,true,!dieValid||!!restriction||blocked||status.expended||!plan.available):
      <div className="condition-actions">{button(askGM?'Request GM Choice':'Pay Cost', pay, true, invalidTarget||requireTrigger&&!trigger||!dieValid||payment==='critical'&&choice!=='No Effort'||blocked||!!restriction||status.expended||!plan.available||missingCompulsion||damages.length>1&&!damage)}{!required&&button('Cancel', cancel)}</div>}
      </div>
    </>}
    {!required && fromList && !!uses.length && <div className="condition-actions pending-footer">{button('‹ Pending Uses',start)}</div>}
    {error && <p role="alert">{error}</p>}
  </section></SheetDialog>}
  </>
}
