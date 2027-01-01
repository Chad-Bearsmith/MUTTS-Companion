import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import {URL,fileURLToPath} from 'node:url'
import {build} from 'vite'
import {newActor} from '../../src/exchange.ts'
import {chromium} from 'playwright'

test('The roller confirms private effects while legacy declarations and Critical choices retain GM review',async t=>{
  const directory=fileURLToPath(new URL('../../src/',import.meta.url))
  const assets=await build({configFile:false,logLevel:'silent',plugins:[{name:'review-surface',resolveId:id=>id==='surface'||id.endsWith('/surface')?'\0surface':null,
    load:id=>id==='\0surface'?['resolution','recipient-request','card-prompt','critical','card-history','roll-basis'].map(n=>'export * from '+JSON.stringify(directory+n+'.js')).join('\n'):null}],
    build:{write:false,lib:{entry:'surface',name:'surface',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const player=await browser.newPage(),gm=await browser.newPage()
  await player.exposeFunction('sendQuery',(name,data)=>gm.evaluate(({name,data})=>globalThis.CONFIG.queries[name](data,{user:{id:'p',active:true,viewedScene:'s'}}),{name,data}))
  for(const page of [gm,player]){
    await page.route('https://resolution.test/',route=>route.fulfill({body:'<main></main>',contentType:'text/html'}))
    await page.goto('https://resolution.test/')
    await page.addScriptTag({content:assets[0].output[0].code})
    await page.evaluate(async isGM=>{
      const requests={},selected={},history={},reactions={},hooks={},roll={roller:'Actor.pc',name:'Strike',degrees:10,fn:'Action',effects:[{action:'damage',label:'Fire Damage'}]}
      const actor={name:'Secret GM Sheet Name',uuid:'Actor.enemy',isOwner:isGM,visible:isGM,
        testUserPermission:()=>isGM,getFlag:()=>undefined}
      const token={id:'t',uuid:'Scene.s.Token.t',documentName:'Token',name:'Sentry',actor,object:{isVisible:true},getFlag:()=>undefined}
      token.parent={id:'s',tokens:new Map([['t',token]])}
      globalThis.game={user:{id:isGM?'gm':'p',isGM,isActiveGM:isGM},users:{activeGM:{query:globalThis.sendQuery}},settings:{get:()=>({colorScheme:{applications:'dark'}})},actors:[],messages:new Map()}
      globalThis.CONFIG={queries:{}}
      globalThis.Hooks={on:(event,fn)=>hooks[event]=fn}
      globalThis.ui={notifications:{error:e=>globalThis.error=e}}
      globalThis.canvas={scene:{tokens:isGM?[]:[token]}}
      const roller={uuid:'Actor.pc',testUserPermission:u=>u.id==='p'}
      globalThis.fromUuidSync=id=>id===token.uuid?token:id===actor.uuid?actor:id===roller.uuid?roller:undefined
      const message={id:'message',author:{id:'p'},flags:{mutts:{}},isAuthor:!isGM,visible:true,isContentVisible:true,
        getFlag:(_,k)=>k==='rollCard'?roll:k==='requestedTokens'?requests:k==='selectedRecipients'?selected:k==='reactionValues'?reactions:k==='history'?history:undefined,
        update:async changes=>{
          for(const [key,value] of Object.entries(changes)){
            const [, ,flag,id,field]=key.split('.')
            if(flag==='selectedRecipients')selected[id]=value
            if(flag==='reactionValues')(reactions[id]??={})[field]=value
          }
        },
        setFlag:(_,key,value)=>{requests[key.split('.')[1]]=value},
        renderHTML:async()=>{
          const element=globalThis.document.createElement('article'),content=globalThis.document.createElement('div')
          content.className='message-content';element.append(content)
          const scope=()=>{if(!isGM)throw Error('Private data read');return {state:{effects:[],damage:12}}}
          content.append(globalThis.surface.resolutionView(message,roll,scope,async(_effect,_amount,_index,_row,review)=>{
            review.validate();globalThis.resolved=review.outcome
            history.result={key:'message_0',token:token.uuid,label:review.outcome};hooks.updateChatMessage(message,{},{})
          }))
          hooks.renderChatMessageHTML(message,element)
          return element
        }}
      globalThis.recordRemoteOutcome=()=>{
        history.result={key:'message_0',token:token.uuid,label:'Failed',selectionIds:Object.keys(selected)}
        hooks.updateChatMessage(message,{},{})
      }
      if(isGM)selected[await globalThis.surface.selectionId(message,token.uuid)]=true
      globalThis.game.messages.set('message',message)
      globalThis.modernRoll=async()=>{
        const target=await globalThis.surface.selectionId(message,token.uuid)
        Object.assign(roll,{sceneRevision:'initial',total:35,die:25,critical:false,mode:'ordinary',
          declaredTargets:[target],funding:{id:'ap'},costReceipt:'1 AP'})
        delete history.result
        for(const obj of [requests,reactions])for(const k of Object.keys(obj))delete obj[k]
        globalThis.canvas.scene={id:'s',tokens:[token]}
        const flags={appliedCards:{message_payment:true},cardReceipts:{message_payment:{
          rollBasis:await globalThis.surface.rollBasis(roll),recipient:roller.uuid}}}
        roller.getFlag=(_,k)=>flags[k]
        const applied={}
        actor.getFlag=(_,k)=>k==='appliedCards'?applied:undefined
        const old=message.getFlag
        message.getFlag=(ns,k)=>k==='rolledSkill'?roll.name:old(ns,k)
        message.rolls=[{total:roll.die}]
        globalThis.surface.registerRecipientRequests(()=>({state:{effects:[]}}),async(e,n,index,row,review)=>{
          review.validate()
          globalThis.received=[e.action,n,review.delegated]
          applied['message_'+index]=true
        })
        globalThis.document.querySelector('main').replaceChildren(await message.renderHTML())
      }
      globalThis.surface.registerRecipientRequests()
      globalThis.surface.registerCardPrompts()
      return message.renderHTML().then(node=>globalThis.document.body.querySelector('main').append(node))
    },page===gm)
  }
  await player.getByRole('button',{name:'Add',exact:true}).click()
  await player.getByRole('checkbox',{name:'Sentry'}).check()
  await player.getByRole('button',{name:'Confirm'}).click()
  assert.equal(await player.getByText('Secret GM Sheet Name').count(),0)
  await player.getByRole('button',{name:'Open Resolution'}).click()
  const playerPrompt=player.getByRole('dialog',{name:'Strike'})
  await playerPrompt.getByRole('button',{name:'Ask GM to Review'}).click()
  const prompt=gm.getByRole('dialog',{name:'Strike'})
  await prompt.waitFor()
  const header=prompt.locator('.heading').first()
  const before=await header.boundingBox()
  await gm.mouse.move(before.x+10,before.y+8);await gm.mouse.down()
  await gm.mouse.move(before.x+55,before.y+42);await gm.mouse.up()
  const after=await header.boundingBox()
  assert.ok(Math.abs(after.x-before.x)>15 || Math.abs(after.y-before.y)>15)
  await prompt.getByLabel('Opposing Final DoS',{exact:true}).fill('11')
  await prompt.getByRole('button',{name:'Resolve Failure'}).click()
  await prompt.waitFor({state:'hidden'})
  assert.equal(await playerPrompt.isVisible(),true,'sending a request leaves the player waiting for its receipt')
  await player.evaluate(()=>globalThis.recordRemoteOutcome())
  await playerPrompt.waitFor({state:'hidden'})
  assert.equal(await gm.evaluate(()=>globalThis.resolved),'Failed')
  assert.equal(await player.evaluate(()=>globalThis.error),undefined)

  // A public token may have no accessible Actor at all on the player's client.
  for(const page of [gm,player])await page.evaluate(()=>globalThis.modernRoll())
  await player.getByRole('button',{name:'Open Resolution'}).click()
  const confirmEffect=playerPrompt.getByRole('button',{name:'Confirm',exact:true})
  await confirmEffect.waitFor()
  await player.evaluate(()=>{
    globalThis.active=globalThis.game.users.activeGM
    globalThis.game.users.activeGM=null
    for(const el of globalThis.document.querySelectorAll('[data-scene-recipients]'))el.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
  })
  const offline=playerPrompt.getByRole('button',{name:'Awaiting GM Connection'})
  await offline.waitFor()
  assert.ok(await offline.isDisabled())
  await player.evaluate(()=>{
    globalThis.game.users.activeGM=globalThis.active
    for(const el of globalThis.document.querySelectorAll('[data-scene-recipients]'))el.dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
  })
  await confirmEffect.click()
  await gm.waitForFunction(()=>globalThis.received!==undefined)
  assert.deepEqual(await gm.evaluate(()=>globalThis.received),['damage',10,true])
  assert.equal(await prompt.isVisible(),false)
  assert.equal(await player.getByText('Secret GM Sheet Name').count(),0)
  assert.equal(await player.evaluate(()=>globalThis.error),undefined)
  await player.evaluate(()=>globalThis.recordRemoteOutcome())
  await playerPrompt.waitFor({state:'hidden'})

  // The roller chooses generic Critical Success. Only the GM can choose a Critical Failure.
  for(const page of [player,gm]){
    await page.evaluate(({isGM,actor})=>{
      const roller={...actor,items:[],uuid:'Actor.pc',id:'pc',documentName:'Actor',isOwner:true,effects:new Map(),flags:{},getFlag:(_,k)=>roller.flags[k]}
      const msg={id:'criticalCard',documentName:'ChatMessage',isAuthor:!isGM,
        getFlag:()=>({}),canUserModify:()=>true}
      globalThis.fromUuidSync=()=>roller
      globalThis.game.messages.set(msg.id,msg)
      globalThis.CONST={DOCUMENT_OWNERSHIP_LEVELS:{OWNER:3}}
      globalThis.foundry={utils:{randomID:()=>globalThis.crypto.randomUUID().slice(0,16)},documents:{modifyBatch:async operations=>{
        for(const op of operations.filter(o=>o.action==='update'))for(const data of op.updates){
          for(const [key,value] of Object.entries(data)){
            if(key==='flags.mutts.rollCard.criticalChoice'){
              // A nested flags object would replace this dotted choice during Foundry expansion.
              if(Object.hasOwn(data,'flags') || !Object.keys(data).some(k=>k.startsWith('flags.mutts.history.')))throw Error('Critical and history must survive the same update')
              globalThis.savedChoice=value
            }
            const [,namespace,flag,id]=key.split('.')
            if(op.documentName==='Actor' && namespace==='mutts' && id)(roller.flags[flag]??={})[id]=value
          }
        }
      }}}
      const content=globalThis.document.querySelector('main')
      globalThis.renderCritical=(degrees,automatic=false,tracked=true)=>{
        globalThis.game.combat=tracked?{id:'encounter',started:true,round:2,combatants:[{actor:roller}]}:undefined
        const data=JSON.parse(roller.system.portable)
        data.play.root.ap=tracked?1:0
        roller.system.portable=JSON.stringify(data)
        const message={...msg,id:degrees<0?'failedCard':msg.id}
        globalThis.game.messages.set(message.id,message)
        const roll={roller:roller.uuid,degrees,automatic,criticalChoiceRequired:true,...(tracked?{payment:{amount:1},encounterId:'encounter'}:{previousEncounter:null})}
        message.getFlag=(_,key)=>key==='rollCard'?roll:undefined
        content.replaceChildren(globalThis.surface.criticalControl(message,roll))
      }
      globalThis.renderCritical(7)
    },{isGM:page===gm,actor:newActor('character','Scout')})
  }
  // Edition 42 · [Automatic] gives the GM all four success choices, even on a player-authored roll.
  const confirm=page=>page.getByRole('button',{name:'Confirm Critical Choice'})
  assert.equal(await confirm(player).count(),1)
  assert.equal(await confirm(gm).count(),0)
  for(const page of [player,gm])await page.evaluate(()=>globalThis.renderCritical(7,true))
  assert.equal(await player.getByText('Awaiting GM Choice').count(),1)
  assert.equal(await confirm(player).count(),0)
  assert.equal(await confirm(gm).count(),1)
  assert.deepEqual(await gm.getByLabel('Outcome',{exact:true}).locator('option').evaluateAll(rows=>rows.map(o=>o.value)),
    ['','double','free','flair','unhindered'])
  await gm.getByLabel('Outcome',{exact:true}).selectOption('free')
  await confirm(gm).click()
  await gm.waitForFunction(()=>globalThis.savedChoice==='free')
  await player.evaluate(()=>globalThis.renderCritical(7,false,false))
  assert.equal(await player.locator('option[value=free]').count(),0)
  await gm.evaluate(()=>globalThis.renderCritical(-7,false,false))
  assert.deepEqual(await gm.getByLabel('Outcome',{exact:true}).locator('option').evaluateAll(rows=>rows.map(o=>o.value)),
    ['','double','misery','complication'])
  for(const page of [player,gm])await page.evaluate(()=>globalThis.renderCritical(-7))
  assert.equal(await player.getByText('Awaiting GM Choice').count(),1)
  assert.equal(await player.getByRole('button',{name:'Confirm Critical Choice'}).count(),0)
  assert.equal(await gm.locator('option[value=effort]').count(),1)
  await gm.getByLabel('Outcome',{exact:true}).selectOption('misery')
  await gm.getByRole('button',{name:'Confirm Critical Choice'}).click()
  await gm.waitForFunction(()=>globalThis.savedChoice==='misery')
  assert.equal(await gm.evaluate(()=>globalThis.surface.nextModes(globalThis.fromUuidSync()).nextDisadvantage),true)
})
