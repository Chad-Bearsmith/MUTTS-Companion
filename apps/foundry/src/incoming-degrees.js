// MUTTS Skill Rules → Adjustments to Final Degrees of Success, Banes and Boons.
// The group already contains the effective Magnitude of its active sources.
import { bareName } from '@mutts/core/domain/bound-name'
import { conditionId, isEffectActive } from '@mutts/core/library/skill-totals'
import { packLockKey } from '@mutts/core/domain/sheet'
import { catalog } from './exchange.ts'

const key=packLockKey({packId:catalog.id,contentVersion:catalog.contentVersion,rulesRevision:catalog.rulesRevision})
function normalized(value){return bareName(value??'').toLowerCase()}
function bindingMatches(variable,names,category){
  const x=normalized(variable)
  return x && names.some(name=>{
    const n=normalized(name)
    return n && (x===n || x===n+' '+category.toLowerCase())
  })
}

export function recipientAdjustments(groups,effect,{own,unreducable,removed}){
  const condition=catalog.conditions.find(c=>c.id===effect.action)
  const category=condition?.kind??(effect.action==='damage'?'Damage':'')
  const names=[effect.tagName, condition?.id.endsWith('.z')?effect.variable:undefined,condition?.label]
  if(!effect.tagName)names.push(effect.label.replace(/ Damage$/,'').replace(/^(Bane|Boon) · /,''))
  const lines=[]
  for(const group of groups){
    if(!group.value)continue
    const source=group.first
    const id=conditionId(source,key)
    if(!id)continue
    const rule=id.split('.').at(-1)
    let applies=false
    if(rule==='hidden')applies=own===false
    else if(rule==='amplify-bane'||rule==='reduce-bane')applies=category==='Bane'
    else if(rule==='amplify-boon'||rule==='reduce-boon')applies=category==='Boon'
    else if(rule==='amplify-recover'||rule==='reduce-recover')applies=effect.action==='heal'
    else if(rule==='amplify-x'||rule==='reduce-x'){
      const matchesBoon=(rule==='amplify-x')===(source.kind==='Boon')
      applies=(matchesBoon?category==='Boon':['Damage','Bane'].includes(category)) && bindingMatches(source.variable,names,category)
    }else if(removed && effect.action==='remove'){
      const kind=removed.first.kind
      if(rule==='reduce-remove-'+kind.toLowerCase()||rule==='amplify-remove-'+kind.toLowerCase())applies=true
      if(rule==='reduce-remove-x'||rule==='amplify-remove-x'){
        const boon=(rule==='reduce-remove-x')===(source.kind==='Boon')
        applies=kind===(boon?'Boon':'Bane') && bindingMatches(source.variable,[removed.name],kind)
      }
    }
    if(!applies)continue
    const reduction=rule==='hidden'||rule.startsWith('reduce-')
    const ignored=reduction && (unreducable?'Unreducable':group===removed?'Selected for Removal':null)
    lines.push({name:group.name,amount:ignored?0:(reduction?-group.value:group.value),
      sources:group.sources.filter(isEffectActive).map(e=>e.source),ignored:ignored||undefined})
  }
  return lines
}
