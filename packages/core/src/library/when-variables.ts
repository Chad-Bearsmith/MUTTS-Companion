// SRD · Tag Variables. A referenced Tag must bind X/Y/Z, while N may be left open.
import {bareName} from '../domain/bound-name.ts'
import type {ManualTag} from '../domain/sheet.ts'
import {coreReference,currentRestriction} from './official-rules.ts'

export const whenCategories=['Damage','Bane','Boon','Unique','Restriction']
export const whenBinding=(id?:string)=>['flaw.n-when-x','flaw.n-when-x-success','flaw.n-when-x-failure'].includes(id??'')
export const definitions=coreReference.tags.filter(t=>whenCategories.includes(t.category) && t.contexts.includes('Skill') && t.label!=='Z')
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')

// Compile only the official templates. Text supplied by a player is never a pattern.
const templates=definitions.filter(d=>d.parameters.length).map(d=>{
  const slots:string[]=[]
  const pattern=d.label.split(/(\(N×10\)|\b[NXYZ]\b)/).map(part=>{
    if(part==='(N×10)'){slots.push('N');return '(\\(N×10\\)|[0-9]+)'}
    if(!/^[NXYZ]$/.test(part))return escape(part)
    slots.push(part)
    return part==='N'?'(N|[0-9]+)':'(.+?)'
  }).join('')
  const nested=d.parameters.filter(p=>p.kind==='tag').map(p=>p.name)
  return {kind:d.category,slots,nested,pattern:new RegExp('^'+pattern+'$','i')}
})

export function incompleteWhen(value:string) {
  const label=bareName(value)
  if(!/\b[XYZ]\b/.test(label))return false
  return templates.some(({pattern,slots})=>{
    const match=pattern.exec(label)
    return match && slots.some((slot,i)=>slot!=='N' && /\b[XYZ]\b/.test(match[i+1]))
  })
}
export function incompleteBinding(tag:ManualTag){
  return whenBinding(tag.reference?.definitionId) && tag.whenTarget?.kind!=='Skill' &&
    incompleteWhen(tag.variables.find(v=>v.name==='X')?.value??'')
}

export function tagMatches(value:string,name:string,kind?:string,depth=0):boolean{
  // Before Edition 45, pending events stored the printed Restriction name.
  const normalize=(s:string)=>kind && kind!=='Restriction'?bareName(s):currentRestriction(bareName(s))
  const label=normalize(value), actual=normalize(name)
  if(!label || !actual)return false
  if(label.toLowerCase()===actual.toLowerCase())return true
  if(depth>=8 || !/\bN\b/i.test(label))return false
  return templates.some(({kind:category,pattern,slots,nested})=>{
    if(kind && kind!==category)return false
    const expected=pattern.exec(label), resolved=pattern.exec(actual)
    return !!expected && !!resolved && slots.every((slot,i)=>
      slot==='N' && ['N','(N×10)'].includes(expected[i+1].toUpperCase()) ? /^\d+$/.test(resolved[i+1]) :
        expected[i+1].toLowerCase()===resolved[i+1].toLowerCase() ||
        nested.includes(slot) && tagMatches(expected[i+1],resolved[i+1],undefined,depth+1))
  })
}
