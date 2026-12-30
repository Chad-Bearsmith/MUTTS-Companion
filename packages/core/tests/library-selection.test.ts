import test from 'node:test'
import assert from 'node:assert/strict'
import { createBackup } from '@mutts/core/domain/backup'
import { emptySheet, type Skill, type Flaw } from '@mutts/core/domain/sheet'
import { displayChoices, entryChoice, copyNames, planSelection, buildChoices, exportFilename, includeParents, libraryChoices, searchChoices, matchingChoices, selectionLeaves, selectionName } from '@mutts/core/library/library-selection'
import { copyEntries } from '@mutts/core/library/item-exchange'

const id = ()=>crypto.randomUUID()
const base = {description:'',tags:[]}
const skill:Skill = {...base,id:id(),name:'Élan',function:'Action',buildPoints:80,total:null}
const flaw:Flaw = {...base,id:id(),name:'Oath',flawPoints:25,magnitude:null,bane:null}
const now = new Date().toISOString()

test('Sheet copies may share build IDs. Mixed selections keep each source and Independent build separate.',()=>{
  const partner:Skill = {...skill,id:id(),name:'Partner',function:'Independent',
    entity:{skills:[skill],flaws:[flaw],flawAllowance:30}}
  const sheets = ['Rowan','Flesh Pit'].map((name,i)=>({
    id:id(),name,revision:1,createdAt:now,updatedAt:now,
    sheet:{...emptySheet(),...i && {sheetType:'enemy' as const},skills:[skill,partner],flaws:[flaw]},
  }))
  const json = JSON.stringify(createBackup(sheets,undefined,[],[],[{entry:skill},{entry:flaw}]))
  const {nodes,preselect} = buildChoices(json,false,id)
  assert.equal(preselect,false)
  assert.deepEqual(nodes.map(n=>n.name),['Characters','Enemies','Skills','Flaws'])
  const rows = selectionLeaves(nodes)
  assert.equal(rows.length,8)
  assert.equal(new Set(rows.map(row=>row.id)).size,8)
  const imported = copyEntries(rows.map(row=>row.entry!),id)
  assert.equal(imported.skills.length,5)
  assert.equal(imported.flaws.length,3)
  assert.ok(imported.skills.some(s=>s.function==='Independent' && s.entity?.flaws[0].name==='Oath'))
  const blocked = selectionLeaves(buildChoices(json,true,id).nodes).filter(row=>row.blocked)
  assert.deepEqual(blocked.map(row=>row.name),['Partner','Partner'])
  assert.throws(()=>buildChoices(JSON.stringify(createBackup([])),false,id),/no Skills or Flaws/)
  assert.throws(()=>buildChoices('{"format":"mutts-companion-backup","schemaVersion":99}',false,id),/unsupported/)
})

test('A selection includes its ancestors, never sibling sheets or unrelated empty folders',()=>{
  const nodes = libraryChoices([
    {tab:'enemy',id:'f1',folder:true,folderId:null,name:'Creatures',order:0},
    {tab:'enemy',id:'f2',folder:true,folderId:'f1',name:'Forest',order:0},
    {tab:'enemy',id:'f3',folder:true,folderId:'f1',name:'Empty',order:1},
    {tab:'enemy',id:'a',folderId:'f2',name:'Wolf [E Rank]',order:0},
    {tab:'enemy',id:'b',folderId:'f2',name:'Deer',order:1},
    {tab:'skills',id:'c',folderId:null,name:'Skulk',order:2},
  ])
  const match = (q:string)=>includeParents(nodes,new Set(selectionLeaves(matchingChoices(nodes,q)).map(n=>n.id)))
  assert.deepEqual(match('wolf'),new Set(['f1','f2','a']))
  assert.deepEqual(match('empty'),new Set(['f1','f3']))
  assert.equal(selectionName(nodes,match('forest')),'Forest')
  assert.equal(selectionName(nodes,match('wolf')),'Wolf [E Rank]')
  assert.equal(selectionName(nodes,match('')),'MUTTS Library')
  assert.equal(exportFilename('Élan [E Rank]'),'Élan [E Rank].json')
  assert.equal(exportFilename('Crew: Wolf/Deer.json'),'Crew- Wolf-Deer.json')
})

test('Matching portable IDs support independent decisions before folder inclusion',()=>{
  const nodes=libraryChoices([
    {id:'group',name:'Party',folder:true,folderId:null,tab:'character',order:0},
    {id:'a',name:'Elara',folderId:'group',tab:'character',order:1,match:{name:'Elara'}},
    {id:'b',name:'Elara',folderId:null,tab:'character',order:2},
    {id:'c',name:'Marcus',folderId:null,tab:'character',order:3,match:{name:'Saved Marcus'}},
    {id:'d',name:'Conflict',folderId:null,tab:'character',order:4,match:{name:'Wrong type',copyOnly:true}},
    {id:'e',name:'Unresolved',folderId:null,tab:'character',order:5,blocked:true},
  ])
  const leaves=selectionLeaves(nodes)
  const all=new Set(leaves.map(n=>n.id))
  const names=copyNames(leaves,['ELARA (copy)'])
  assert.deepEqual([...planSelection(nodes,all,'Skip',new Map(),names).ids],['b'])
  const plan=planSelection(nodes,all,'Replace',new Map([['a','Copy']]),names)
  assert.deepEqual([...plan.ids],['a','b','c','group'])
  assert.deepEqual([...plan.copies],[['a','Elara (Copy 2)']])
  assert.deepEqual([...plan.replacements],['c'])
  assert.deepEqual([...plan.skipped],['d'])
  assert.equal(planSelection(nodes,new Set(['b']),'Copy',new Map([['c','Replace']]),names).replacements.size,0)
})

test('Build keeps source folders and only opens paths to direct search matches',()=>{
  const [party,team,combat]=[id(),id(),id()]
  const row={id:id(),name:'Rowan',revision:1,createdAt:now,updatedAt:now,
    sheet:{...emptySheet(),skills:[skill],flaws:[flaw]}}
  const source=JSON.stringify(createBackup([{...row,placement:{folderId:team,order:0}}],undefined,[
    {id:party,name:'Party',tab:'character',order:0,folderId:null},
    {id:team,name:'Team',tab:'character',order:0,folderId:party},
    {id:combat,name:'Combat',tab:'skills',order:0,folderId:null},
  ],[],[{entry:skill,placement:{folderId:combat,order:0}}]))
  const {nodes,preselect}=buildChoices(source,false,id)
  assert.equal(preselect,false)
  assert.deepEqual(nodes.map(n=>n.name),['Characters','Skills'])
  assert.equal(nodes[1].children?.[0].name,'Combat')
  const actor=searchChoices(nodes,'rowan')
  assert.deepEqual(selectionLeaves(actor.visible).map(n=>n.name),['Élan','Oath'])
  assert.deepEqual(actor.expanded,new Set(['character',party,team,row.id]))
  const entry=searchChoices(nodes,'Oath')
  assert.deepEqual(entry.expanded,new Set([...actor.expanded,row.id+'/flaws']))
  assert.equal(buildChoices(JSON.stringify(createBackup([row])),false,id).preselect,true)
  assert.equal(buildChoices(JSON.stringify(createBackup([{...row,placement:{folderId:party,order:0}}],undefined,
    [{id:party,name:'Party',tab:'character',order:0,folderId:null}])),false,id).preselect,false)
})

test('Exchange previews sort only displayed Skills and Flaws, retaining folders and portable identities',()=>{
  const skills=['Prism 10','prism 2','Amber'].map(name=>({...skill,id:id(),name}))
  const flaws=['Zenith','Dawn'].map(name=>({...flaw,id:id(),name}))
  const entries=[...skills,...flaws]
  const nodes=libraryChoices([
    ...entries.map((entry,i)=>({...entryChoice(entry),tab:i<3?'skills':'flaws',order:2*i,folderId:null})),
    {id:'folder',tab:'skills',name:'My Folder',order:1,folder:true,folderId:null},
  ])
  const original=JSON.stringify(nodes)
  const displayed=displayChoices(nodes)
  assert.deepEqual(displayed.map(g=>g.children?.map(c=>c.name)),[['Amber','My Folder','prism 2','Prism 10'],['Dawn','Zenith']])
  assert.equal(displayed[0].children?.[0].entry,skills[2])
  assert.equal(JSON.stringify(nodes),original)
  const child=entryChoice({...skill,function:'Independent',entity:{skills,flaws,flawAllowance:30}})
  assert.deepEqual(child.build?.map(line=>line.split(' · ')[0]),['Amber','prism 2','Prism 10','Dawn','Zenith'])
  assert.deepEqual(skills.map(s=>s.name),['Prism 10','prism 2','Amber'])
  const file={id:'file',name:'Export',children:skills.map(({id,name})=>({id,name}))}
  assert.equal(displayChoices([{id:'skills',name:'Skills',children:[file]}])[0].children?.[0].children?.[0].name,'Amber')
})
