import assert from 'node:assert/strict'
import test from 'node:test'
import {historyEntry,historyUpdate,selectionId,registerCardHistory} from '../src/card-history.js'
import {appliedReceipt,commitReceipt} from '../src/card-receipt.js'

test('A private recipient leaves only an application marker on the originating message', t=>{
  const saved={game:globalThis.game,CONST:globalThis.CONST}
  t.after(()=>Object.assign(globalThis,saved))
  globalThis.CONST={DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3}}
  globalThis.game={users:[{id:'player'}]}
  const actor={ownership:{default:3},testUserPermission:()=>false}
  const key='roll_0',record={name:'Recipient',label:'Damage',details:'Damage 4 → 9',review:'Final DoS 5'}
  assert.deepEqual(historyEntry(actor,key,record),{key})
  actor.testUserPermission=()=>true
  assert.deepEqual(historyEntry(actor,key,record),{key,...record})
  actor.isToken=true
  assert.deepEqual(historyEntry(actor,key,record),{key})
})

test('Multi-recipient progress indexes only the applied selection without disclosing private identities',async t=>{
  const saved={canvas:globalThis.canvas,CONST:globalThis.CONST}
  t.after(()=>Object.assign(globalThis,saved))
  const doc={uuid:'Actor.private',ownership:{default:0}}
  const token={uuid:'Scene.scene.Token.sentry',actor:doc,getFlag:()=>undefined}
  const other={...token,uuid:'Scene.scene.Token.other',actor:{uuid:'Actor.other'}}
  globalThis.canvas={scene:{tokens:[token,other]}}
  globalThis.CONST={DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3}}
  const message={id:'roll',getFlag:(_,flag)=>flag==='selectedRecipients'?selected:undefined}
  const id=await selectionId(message,token.uuid),selected={[id]:true,[await selectionId(message,other.uuid)]:true}
  const result=await historyUpdate(doc,'roll_1',{transaction:'receipt',label:'Failed'},message)
  assert.deepEqual(result.flags.mutts.history.receipt,{key:'roll_1',selectionIds:[id]})
})

test('An unlinked token does not inherit a completed application from its base Actor',()=>{
  const flags={appliedCards:{roll_0:true},cardReceipts:{roll_0:{recipient:'Actor.base'}}}
  const token={uuid:'Scene.scene.Token.id.Actor.base',getFlag:(_,key)=>flags[key]}
  assert.equal(appliedReceipt(token,'roll_0'),undefined)
  flags.cardReceipts.roll_0.recipient=token.uuid
  assert.equal(appliedReceipt(token,'roll_0'),true)
  delete flags.cardReceipts.roll_0
  assert.equal(appliedReceipt(token,'roll_0'),true,'older saves retain their duplicate guard')
})

test('A restricted chat flag cannot reject an owned recipient update; the active GM indexes the receipt',async t=>{
  const saved={game:globalThis.game,CONST:globalThis.CONST,Hooks:globalThis.Hooks,foundry:globalThis.foundry}
  t.after(()=>Object.assign(globalThis,saved))
  const gm={id:'gm',isActiveGM:true,isGM:true}, player={id:'player'}
  const users=[gm,player]
  users.activeGM=gm
  users.get=id=>users.find(user=>user.id===id)
  const game={user:player,users,messages:new Map()}, receipts={}, archive=[], hooks={}
  const actor={uuid:'Actor.a',id:'a',name:'A',documentName:'Actor',effects:new Map(),isOwner:true,
    getFlag:(_,key)=>key==='cardReceipts'?receipts:undefined}
  const message={id:'roll',documentName:'ChatMessage',getFlag:()=>undefined,
    canUserModify:(user,action,changes)=>action==='update' && (!changes?.flags || user===gm),
    update:changes=>archive.push(changes)}
  game.messages.set(message.id,message)
  Object.assign(globalThis,{game,CONST:{DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3}},Hooks:{on:(name,fn)=>hooks[name]=fn},
    foundry:{utils:{randomID:()=>globalThis.crypto.randomUUID()},documents:{modifyBatch:async operations=>{
      assert.equal(operations.some(op=>op.documentName==='ChatMessage'),false)
      const op=operations.find(op=>op.documentName==='Actor')
      receipts.roll_0=op.updates[0]['flags.mutts.cardReceipts.roll_0']
    }}}})
  registerCardHistory()
  await commitReceipt(actor,'roll_0','Apply Damage',()=>({changes:{}}))
  const change={flags:{mutts:{cardReceipts:receipts}}}
  await hooks.updateActor(actor,change,{},player.id)
  assert.deepEqual(archive,[])
  game.user=gm
  await hooks.updateActor(actor,change,{},player.id)
  assert.deepEqual(archive,[{flags:{mutts:{history:{[receipts.roll_0.transaction]:{key:'roll_0'}}}}}])
})

test('A confirmed Flaw occurrence retains its applied entry and a retry cannot apply it again',async t=>{
  const saved={game:globalThis.game,foundry:globalThis.foundry}
  t.after(()=>Object.assign(globalThis,saved))
  const records={},applied={},key='roll_0_flaw_0123456789abcdef'
  const actor={id:'wolf',uuid:'Actor.wolf',name:'Warwolf',documentName:'Actor',isOwner:true,effects:new Map(),
    getFlag:(_,flag)=>({appliedCards:applied,cardReceipts:records})[flag]}
  let writes=0
  globalThis.game={messages:new Map()}
  globalThis.foundry={utils:{randomID:()=>globalThis.crypto.randomUUID()},documents:{modifyBatch:async operations=>{
    const [update]=operations.find(op=>op.documentName==='Actor').updates
    records[key]=update['flags.mutts.cardReceipts.'+key]
    applied[key]=update['flags.mutts.appliedCards.'+key]
    writes++
  }}}
  const confirm=()=>commitReceipt(actor,key,'Wounded Pride',()=>({changes:{},flawEvent:true,details:'Static Magnitude 0 → 5'}))
  await confirm()
  assert.equal(records[key].flawEvent,true)
  assert.equal(records[key].details,'Static Magnitude 0 → 5')
  await assert.rejects(confirm(),/Already applied/)
  assert.equal(writes,1)
})

test('A pending Recurring trigger from 0.15.219 is not a receipt, including on failure',async t=>{
  const {stableId}=await import('../src/card-history.js')
  const {effectSource}=await import('../src/responses.js')
  const saved={game:globalThis.game,foundry:globalThis.foundry,fromUuidSync:globalThis.fromUuidSync}
  t.after(()=>Object.assign(globalThis,saved))
  const records={roll_0:{task:{kind:'recurring-x'}}},applied={},key='roll_0_event'
  const doc={id:'wolf',uuid:'Actor.wolf',documentName:'Actor',isOwner:true,effects:new Map(),
    getFlag:(_,flag)=>({appliedCards:applied,cardReceipts:records})[flag]}
  const id=await stableId(doc.uuid+'/'+key)
  const movement={pending:true,effect:'Recurring Piercing',eventKey:id,token:'Token.wolf'}
  const original={id:'roll',visible:true,isContentVisible:true}
  globalThis.game={messages:new Map([[id,{flags:{mutts:{movement}}}],['roll',original]])}
  globalThis.fromUuidSync=()=>({actor:doc})
  assert.equal(await effectSource(movement),original)
  globalThis.game.messages.delete('roll')
  let writes=0
  globalThis.foundry={utils:{randomID:()=>globalThis.crypto.randomUUID()},documents:{modifyBatch:async operations=>{
    const [update]=operations.find(op=>op.documentName==='Actor').updates
    records[key]=update['flags.mutts.cardReceipts.'+key]
    applied[key]=update['flags.mutts.appliedCards.'+key]
    writes++
  }}}
  const confirm=()=>commitReceipt(doc,key,movement.effect,()=>({changes:{},details:'Failed · Final DoS -24'}),doc.uuid,true)
  await confirm()
  assert.equal(records[key].details,'Failed · Final DoS -24')
  await assert.rejects(confirm(),/Already applied/)
  assert.equal(writes,1)
})
