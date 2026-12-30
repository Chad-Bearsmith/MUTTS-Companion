import { summonBinding, summonChoice } from '@mutts/core/library/summon-flaws'
import {bareName,tagDisplayName} from '@mutts/core/domain/bound-name'
import {findLinkedTag,hasTagBinding} from '@mutts/core/library/reference'

// Three-way review keeps independent edits and addresses embedded entries by their portable ID.
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const record=v=>v!=null && typeof v==='object' && !Array.isArray(v)
const fields={buildPoints:'Build Points',flawPoints:'Flaw Points',total:'Manual Skill Total',magnitude:'Manual Static Magnitude',entity:'Independent',nestedTag:'Bound Tag',gmApprovedNegativeCost:'Negative Tag Cost Approval'}

export function reviewBuild(base,draft,current,keepDraft=new Set()){
  const changes=[]
  function merge(before,ours,theirs,path,labels) {
    if(same(before,theirs))return ours
    if(same(ours,theirs))return theirs
    if([before,ours,theirs].every(record)){
      const keys=new Set([...Object.keys(theirs),...Object.keys(ours),...Object.keys(before)])
      const entries=[]
      for(const k of keys){
        const result=merge(before[k],ours[k],theirs[k],[...path,k],[...labels,fields[k]??k[0].toUpperCase()+k.slice(1)])
        if(result!==undefined)entries.push([k,result])
      }
      return Object.fromEntries(entries)
    }
    if([before,ours,theirs].every(a=>Array.isArray(a)&&a.every(v=>record(v)&&v.id))){
      const index=a=>new Map(a.map(v=>[v.id,v]))
      const maps=[before,ours,theirs].map(index)
      const ids=new Set([...theirs,...ours,...before].map(v=>v.id))
      return [...ids].map(id=>{
        const values=maps.map(m=>m.get(id))
        const item=values[2]??values[1]??values[0]
        return merge(...values,[...path,id],[...labels,item.name??item.label??'Entry'])
      }).filter(v=>v!==undefined)
    }
    const key=JSON.stringify(path),conflict=!same(before,ours)
    changes.push({key,label:labels.join(' › '),draft:ours,current:theirs,conflict})
    return conflict && keepDraft.has(key)?ours:theirs
  }
  return {entry:merge(base,draft,current,[],[]),changes}
}

export function buildValueLabel(value) {
  if(value==null || value==='')return 'Empty'
  if(Array.isArray(value))return value.map(buildValueLabel).join(', ')||'None'
  if(record(value))return value.name && value.value!==undefined ? value.name+' = '+value.value : value.name??value.label??'Entry'
  if(typeof value==='string' && value.startsWith('data:image/'))return 'Embedded Portrait'
  return String(value)
}

// Designer decision R28: only different X or Z bindings distinguish repeated Tags.
export function repeatBinding(definition){
  if(definition.id==='reward-unique.attached-to-x')return undefined
  return definition.parameters.find(parameter=>parameter.name==='X' || parameter.name==='Z')?.name
}

function validateTagCopies(pack,entry,original,skills){
  function groups(tags){
    const byDefinition=new Map()
    for(const tag of tags){
      const def=findLinkedTag(pack,tag)
      if(!def)continue
      const parameter=repeatBinding(def)
      const value=parameter==='X' && tag.nestedTag ? tagDisplayName(tag.nestedTag) :
        tag.variables.find(v=>v.name===parameter)?.value ?? ''
      const binding=summonBinding(def.id) ? summonChoice(tag,skills) : bareName(value).toLowerCase()
      const copies=byDefinition.get(def.id)??new Map()
      copies.set(tag.id,binding)
      byDefinition.set(def.id,copies)
    }
    return byDefinition
  }
  const previous=groups(original?.tags??[])
  for(const [definition,copies] of groups(entry.tags)){
    if(copies.size<2)continue
    const before=previous.get(definition)
    for(const [id,binding] of copies){
      if(before?.get(id)===binding && before.size>1)continue
      if(!binding || [...copies].some(([other,value])=>other!==id && value===binding)){
        const tag=entry.tags.find(t=>t.id===id)
        const parameter=repeatBinding(findLinkedTag(pack,tag))
        const reason=parameter?'requires a distinct '+parameter+' binding for each copy.':'can only be selected once.'
        throw new Error(entry.name+' · '+tag.label+' '+reason)
      }
    }
  }
}

// Check changed inputs in the entire draft, including collapsed rows and subordinate editors.
// An untouched legacy value or an intentionally unfinished (empty) binding may round-trip.
export function validateBuildTags(pack,base,entry,skills=[]) {
  function checkTag(tag,old,owner) {
    const def=findLinkedTag(pack,tag)
    for(const param of def?.parameters??[]){
      if(param.kind!=='integer')continue
      const value=tag.variables.find(v=>v.name===param.name)?.value.trim()
      if(!value || old?.reference?.definitionId===def.id && old.variables.find(v=>v.name===param.name)?.value.trim()===value)continue
      if(!hasTagBinding(value,param)){
        const bounds=[param.minimum!=null?'minimum '+param.minimum:param.name==='N'?'minimum 1':'',param.maximum!=null?'maximum '+param.maximum:''].filter(Boolean).join(', ')
        throw new Error(owner+' · '+tag.label+' · '+param.name+' requires a whole number'+(bounds?' ('+bounds+')':'')+'.')
      }
    }
    if(tag.nestedTag)checkTag(tag.nestedTag,old?.nestedTag?.id===tag.nestedTag.id?old.nestedTag:undefined,owner)
  }
  function check(current,old){
    validateTagCopies(pack,current,old,skills)
    for(const tag of current.tags)checkTag(tag,old?.tags.find(t=>t.id===tag.id),current.name)
    if(current.bane)checkTag(current.bane,old?.bane?.id===current.bane.id?old.bane:undefined,current.name)
    for(const list of ['skills','flaws'])for(const child of current.entity?.[list]??[]){
      check(child,old?.entity?.[list].find(e=>e.id===child.id))
    }
  }
  check(entry,base)
}
