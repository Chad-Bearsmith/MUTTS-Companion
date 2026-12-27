import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sceneRecipients, rollRecipients, targetsSelf } from '../src/scene-recipients.js'
import { recipientAdjustments } from '../src/incoming-degrees.js'
import { catalog } from '../src/exchange.ts'
import { groupsOf } from '../src/effect-panel.js'
import { finalDegrees } from '../src/final-degrees.ts'
import { declarationLocked, resolutionRecipient } from '../src/recipient-request.js'
import { zoneOf, tokenMoves } from '../src/zone-position.js'

test('visible scene tokens resolve to unique linked Actors, separate synthetic Actors and placed Independent Items',()=>{
  const doc=uuid=>({uuid,visible:true})
  const a=doc('actor'),b=doc('token1'),c=doc('token2')
  const independent={...doc('sub'),documentName:'Item',type:'skill',system:{portable:'{"entry":{"function":"Independent"}}'}}
  const token=(actor,name,hidden=false,visible=true,link)=>({actor,name,hidden,object:{isVisible:visible},getFlag:()=>link})
  const board={scene:{tokens:[token(a,'Main'),token(a,'Main 2'),token(b,'Enemy'),token(c,'Enemy'),token(a,'Ally',false,true,'sub'),
    token(doc('secret'),'Secret',true),token(doc('fog'),'Unseen',false,false),token(doc('orphan'),'Missing',false,true,'stale')]}}
  const resolve=id=>id==='sub'?independent:null
  const rows=sceneRecipients(board,false,resolve)
  assert.deepEqual(rows.map(r=>r.doc.uuid),['sub','token1','token2','actor'])
  assert.equal(new Set(rows.map(r=>r.label)).size,4)
  assert.equal(sceneRecipients(board,true,resolve).length,6)
  assert.deepEqual(sceneRecipients({},false,resolve),[])
})

function source(kind,id,current,variable,active=true){
  const definitionId='condition.'+kind.toLowerCase()+'.'+id
  return {kind,id:globalThis.crypto.randomUUID(),source:id,name:catalog.conditions.find(d=>d.id===definitionId).label,variable,active,current,static:false,
    catalog:{packId:catalog.id,rulesRevision:catalog.rulesRevision,contentVersion:catalog.contentVersion,definitionId}}
}
const fire={action:'damage',tagName:'Fire',label:'Fire Damage'}
const fatigue={action:'condition.bane.fatigue',tagName:'Fatigue',label:'Bane · Fatigue'}
const self={own:true},other={own:false}
function delta(groups,effect,opts){return recipientAdjustments(groups,effect,opts).reduce((n,l)=>n+l.amount,0)}

test('MUTTS Final DoS use effective active Magnitudes per effect before conversion and after opposition',()=>{
  const groups=groupsOf([source('Boon','hidden',4),source('Boon','hidden',2),source('Boon','reduce-bane',3),
    source('Bane','amplify-bane',10,null,false),source('Boon','reduce-fatigue',2)])
  assert.deepEqual(finalDegrees(22,2,delta(groups,fire,other),null,false),{degrees:15,amount:15})
  assert.deepEqual(finalDegrees(22,2,delta(groups,fatigue,other),null,true),{degrees:12,amount:3})
  assert.equal(delta(groups,fatigue,self),-3)
  assert.equal(delta(groups,fire,{own:null}),0)
  assert.equal(delta(groups,fatigue,{own:false,unreducable:true}),0)
})

test('Reduce X and Amplify X match the incoming Tag and category, Recover is independent, and Unreducable retains increases',()=>{
  const groups=groupsOf([source('Bane','amplify-x',4,'Fire'),source('Boon','reduce-x',3,'Fire Damage'),
    source('Bane','reduce-x',7,'Focus Boon'),source('Boon','amplify-x',2,'Focus'),source('Boon','amplify-recover',5)])
  assert.equal(delta(groups,fire,other),1)
  assert.equal(delta(groups,fire,{...other,unreducable:true}),4)
  assert.equal(delta(groups,{action:'heal',label:'Recover'},other),5)
  const named={action:'condition.boon.z',label:'Boon · Focus',variable:'Focus',tagName:'Focus Boon'}
  assert.equal(delta(groups,named,other),-5)
  assert.equal(delta(groups,{...named,action:'condition.bane.z'},other),0)
})

test('Remove matches the selected condition and ignores its own negative adjustment',()=>{
  const groups=groupsOf([source('Boon','hidden',5),source('Boon','reduce-remove-boon',4),source('Bane','amplify-remove-x',2,'Hidden')])
  const effect={action:'remove',label:'Remove Boon'},removed=groups[0]
  assert.equal(delta(groups,effect,{...other,removed}),-2)
  assert.equal(delta(groups,effect,{...other,removed,unreducable:true}),2)
})

test('Range Tags · Self Only and sole Self pin the roller, including owned off-scene Independents',()=>{
  const actor={uuid:'Actor.root',documentName:'Actor',name:'Owner',isOwner:true,visible:true}
  const independent={...actor,uuid:'Actor.root.Item.pet',documentName:'Item',type:'skill',
    name:'Partner',system:{portable:'{"entry":{"function":"Independent"}}'}}
  const synthetic={...actor,uuid:'Scene.scene.Token.enemy.Actor.root',name:'Enemy 2'}
  const board={scene:{tokens:[{actor,object:{isVisible:true},getFlag:()=>null}]}}
  const resolve=uuid=>[actor,independent,synthetic].find(d=>d.uuid===uuid)
  const roll={fn:'Action',tags:['Recover','Range Self'],roller:independent.uuid}
  assert.deepEqual(rollRecipients(roll,board,false,resolve),[{doc:independent,label:'Partner'}])
  assert.equal(rollRecipients({...roll,roller:synthetic.uuid},board,false,resolve)[0].doc,synthetic)
  assert.deepEqual(rollRecipients({...roll,roller:'gone'},board,false,resolve),[])
  assert.deepEqual(rollRecipients(roll,board,false,()=>({...independent,isOwner:false})),[])
  assert.deepEqual(rollRecipients({...roll,tags:['Range Self','Range 0']},board,false,resolve),[{doc:actor,label:'Owner'}])
  assert.equal(targetsSelf({...roll,fn:'Reaction',tags:['Range Self Only']}),true)
  assert.equal(targetsSelf({...roll,tags:['Self']}),false)
  assert.equal(targetsSelf({...roll,fn:'Independent'}),false)
})

test('Targeting · a native declaration on the second linked token keeps its token identity for the GM',()=>{
  const actor={uuid:'Actor.sentry',isOwner:true}
  const token=id=>({name:id,uuid:'Scene.s.Token.'+id,actor,getFlag:()=>null})
  const a=token('North'),b=token('South'),board={scene:{tokens:[a,b]}}
  const roll={fn:'Action',declaredTargets:['opaque selection']}
  const [row]=rollRecipients(roll,board,true,()=>actor,id=>id===b.uuid)
  assert.equal(row.label,'South')
  assert.equal(row.token,b.uuid)
  assert.deepEqual(row.aliasTokens,[a.uuid])
  assert.equal(rollRecipients(roll,board,true,()=>actor).length,1)
})

test('Edit Targets preserves declarations except for explicit GM corrections and table play',()=>{
  const paid={declaredTargets:['hidden']}
  assert.equal(declarationLocked(paid,false,false),true)
  assert.equal(declarationLocked(paid,false,true),true)
  assert.equal(declarationLocked(paid,true,false),true)
  assert.equal(declarationLocked(paid,true,true),false)
  assert.equal(declarationLocked({declaredTargets:[]},false,false),false)
})

test('Move resolves the exact linked token and never substitutes its sibling when deleted',()=>{
  const actor={uuid:'Actor.hound',isOwner:true}
  const scene={tokens:[]}
  const token=(id,zone)=>({id,uuid:'Scene.s.Token.'+id,actor,actorLink:true,actorId:'hound',parent:scene,
    name:id,getFlag:()=>null,flags:{mutts:{zone}}})
  const a=token('Hound',4), b=token('Copy',1)
  scene.tokens.push(a,b)
  globalThis.canvas={scene}
  globalThis.game={user:{isGM:true}}
  try{
    const find=()=>resolutionRecipient({fn:'Action'},{getFlag:()=>null},actor.uuid,b.uuid)
    const mover=scene.tokens.find(t=>t.uuid===find().token)
    assert.equal(zoneOf(mover),1)
    assert.deepEqual(tokenMoves(mover,3).updates,[{_id:'Copy','flags.mutts.zone':3}])
    scene.tokens.pop()
    assert.equal(find(),undefined)
  }finally{
    delete globalThis.canvas
    delete globalThis.game
  }
})
