import { skillFunctions } from '@mutts/core/domain/sheet'
import { tagDisplayName } from '@mutts/core/domain/bound-name'
import { el } from './controls.js'

export function tagLabel(tag){
  return (tag.category==='Range'?'Range ':'')+tagDisplayName(tag)
}

export function tagChips(fn,labels){
  const row=el('span')
  row.className='tags mutts-tag-row'
  if(fn==='Flaw' || skillFunctions.includes(fn)){
    const chip=el('span',fn)
    chip.className='tag mutts-function-tag'
    row.append(chip)
  }
  for(const label of labels){
    const chip=el('span',label)
    chip.className='tag'
    row.append(chip)
  }
  return row
}
