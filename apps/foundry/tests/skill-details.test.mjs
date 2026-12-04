import assert from 'node:assert/strict'
import test from 'node:test'
import {entryCard} from '../src/sheet-model.js'
import {definitions,tagInstance} from '../src/tag-editor.js'

const tag=id=>tagInstance(definitions.find(option=>option.def.id===id))
const state={trackers:[],effects:[],improvement:[]}
function card(fn,tags,play=state){
  const entry={id:'skill',name:'Test',function:fn,description:'',buildPoints:100,tags}
  return entryCard(entry,entry.id,{sheet:{sheetType:'enemy',skills:[entry]},state:play,editable:true})
}

test('Skill detail costs use the same Innate and Exhausting terms as chat payments',()=>{
  const exhausting=tag('restriction.exhausting-n')
  exhausting.variables[0].value='3'
  assert.equal(card('Reaction',[tag('unique.innate')]).facts[0].value,'0 AP · Innate')
  assert.equal(card('Action',[exhausting]).facts[0].value,'3 AP')
  assert.equal(card('Expertise',[]).facts[0].value,'1 AP in Combat')
  assert.equal(card('Passive',[]).facts.some(fact=>fact.label==='Cost'),false)
})

test('Skill detail ranges and Boon costs show alternatives and effective active Magnitude',()=>{
  const use=tag('restriction.use-n-x')
  use.variables=[{name:'N',value:'10'},{name:'X',value:'Sustenance'}]
  const effect={kind:'Boon',name:'Sustenance',source:'Store',active:true,static:false}
  const skill=card('Action',[use,tag('range.distance-2'),tag('range.distance-1'),tag('damage.acid')],{
    ...state,effects:[{...effect,id:'one',current:17},{...effect,id:'two',current:8},{...effect,id:'three',current:25,active:false}]})
  assert.deepEqual(Object.fromEntries(skill.facts.map(f=>[f.label,f.value])),{
    Cost:'1 AP','After Resolution':'Spend 10 Sustenance',Available:'18 Sustenance',Range:'1 or 2 Zones Away',Damage:'Acid'
  })
})
