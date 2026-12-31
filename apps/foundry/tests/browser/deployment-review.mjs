import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import {fileURLToPath,URL} from 'node:url'
import {build} from 'vite'
import {chromium} from 'playwright'
import {itemSource,newItem,readItem} from '../../src/exchange.ts'
import {definitions,tagInstance} from '../../src/tag-editor.js'

test('Deployment · a Skill visible only to the GM still holds the player’s final turn for review',async t=>{
  const bundle=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/deployment.js',import.meta.url)),name:'deployment',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const gm=await browser.newPage(), player=await browser.newPage()
  const entry=readItem(newItem('skill','Prepare the Field')).entry
  entry.tags=[tagInstance(definitions.find(option=>option.def.id==='unique.deployment'))]
  await player.exposeFunction('queryGM',(name,step)=>gm.evaluate(({name,step})=>
    globalThis.CONFIG.queries[name](step,{user:globalThis.game.users[1]}),{name,step}))
  await gm.exposeFunction('broadcastReview',value=>player.evaluate(value=>globalThis.reviewState=value,value))
  for(const page of [gm,player]){
    await page.route('https://deployment.test/',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}))
    await page.goto('https://deployment.test/')
    await page.addScriptTag({content:bundle[0].output[0].code})
    await page.evaluate(({isGM,skill,stuntSkill})=>{
      const gm={id:'gm',active:true,isGM:true,isActiveGM:true,query:globalThis.queryGM}
      const owner={id:'owner',name:'Player',active:true}, users=[gm,owner]
      users.activeGM=gm
      const hooks={},writes=[],updates=[],notes=[]
      globalThis.CONFIG={queries:{}}
      globalThis.Hooks={on:(key,fn)=>hooks[key]=fn,once:()=>{}}
      globalThis.ui={notifications:{info:s=>notes.push(s),warn:s=>notes.push(s),error:s=>notes.push(s)}}
      const item={id:'skill',...skill}
      const items=[item,{...stuntSkill,id:'stunted'}]
      items.has=id=>items.some(i=>i.id===id);items.get=id=>items.find(i=>i.id===id)
      const used={}
      const enemy={uuid:'Actor.enemy',type:'enemy',name:'Enemy',isOwner:isGM,items,getFlag:(_,key)=>key==='deploymentUses'?used:undefined,
        setFlag:async(_,key,value)=>{
          used[key.split('.')[1]]=value
          hooks.updateActor()
        },
        testUserPermission:user=>user.isGM}
      const actor={id:'scout',getFlag:()=>undefined,items:[],isOwner:true,testUserPermission:user=>user===owner}
      const current={id:'scout',actor}, hidden={id:'enemy',actor:enemy}
      const combat={id:'fight',started:true,round:1,turn:1,combatant:current,turns:[hidden,current],settings:{skipDefeated:true},
        combatants:isGM?[hidden,current]:[current],getFlag:(_,key)=>key==='deploymentReview'?globalThis.reviewState:undefined,
        setFlag:async(_,key,value)=>{
          if(!isGM)throw new Error('A player cannot write Combat flags')
          writes.push([key,value])
          globalThis.reviewState=value
          await globalThis.broadcastReview(value)
        },
        nextRound:({finishDeployment=false}={})=>globalThis.deployment.advanceDeploymentRound(combat,finishDeployment,()=>{
          const data={round:2,turn:0}
          hooks.combatRound(combat,data);updates.push(data);combat.round=2;combat.turn=0
        })}
      globalThis.game={user:isGM?gm:owner,users,combats:Object.assign([combat],{get:id=>id===combat.id?combat:undefined}),settings:{get:()=>({colorScheme:{applications:'light'}})}}
      globalThis.deployment.registerDeployment()
      globalThis.encounter={combat,writes,updates,notes}
    },{isGM:page===gm,skill:itemSource(entry,0),stuntSkill:newItem('skill','Step')})
  }
  await player.evaluate(()=>globalThis.encounter.combat.nextRound({finishDeployment:true}))
  assert.deepEqual(await player.evaluate(()=>globalThis.encounter.updates),[])
  assert.deepEqual(await player.evaluate(()=>globalThis.encounter.writes),[])
  assert.equal(await player.getByText('Prepare the Field').count(),0)
  assert.equal(await player.getByText('Step · Stunt Deployment').count(),0)
  assert.match(await gm.getByRole('dialog',{name:'End of Deployment',exact:true}).innerText(),/Prepare the Field/)
  assert.doesNotMatch(await gm.getByRole('dialog',{name:'End of Deployment',exact:true}).innerText(),/Step|Stunt Deployment/)
  assert.equal(await gm.getByRole('button',{name:'Roll'}).count(),1)
  await gm.getByRole('button',{name:'Pass'}).click()
  await gm.waitForFunction(()=>globalThis.encounter.combat.round===2)
  assert.deepEqual(await gm.evaluate(()=>globalThis.encounter.updates),[{round:2,turn:0,'flags.mutts.deploymentReview':'complete'}])
})

// A Deployment is a declaration on a particular combatant, never a reusable
// form for another participant or another combat.
test('Deployment closes on removal or placement while a valid late prompt stays open',async t=>{
  const {newActor}=await import('../../src/exchange.ts')
  const bundle=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/activation.js',import.meta.url)),name:'activation',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.addScriptTag({content:bundle[0].output[0].code})
  const result=await page.evaluate(data=>{
    let placement
    const actor={...data,documentName:'Actor',isOwner:true,uuid:'Actor.scout',getFlag:(_,key)=>key==='placements'?placement:undefined}
    const combat={id:'test',round:2,started:true,combatants:[]}
    const member={id:'late',parent:combat,actor,flags:{mutts:{lateDeployment:true}}}
    combat.combatants.get=id=>combat.combatants.find(m=>m.id===id)
    globalThis.game={actors:[actor],combat,settings:{get:()=>({colorScheme:{applications:'dark'}})}}
    const states=[]
    for(const removed of [true,false]){
      combat.combatants.push(member)
      const dialog=globalThis.activation.activationPrompt(actor,undefined,undefined,member)
      const check=()=>{
        dialog.dispatchEvent(new globalThis.Event('mutts-turn-refresh'))
        states.push(dialog.open)
      }
      check()
      if(removed)combat.combatants.pop()
      else placement={test:{zone:1,children:{}}}
      check()
    }
    return states
  },newActor('character','Scout'))
  assert.deepEqual(result,[true,false,true,false])
})
