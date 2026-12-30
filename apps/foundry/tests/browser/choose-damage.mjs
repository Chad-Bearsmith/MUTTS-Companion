import assert from 'node:assert/strict'
import process from 'node:process'
import {URL,fileURLToPath} from 'node:url'
import {test} from 'node:test'
import {build} from 'vite'
import {chromium} from 'playwright'
import {newActor} from '../../src/exchange.ts'

test('Damage Tags · native form submission requires the live declaration and reviewed total',async t=>{
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/roll.js',import.meta.url)),name:'rollUI',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.route('http://damage.test/',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}))
  await page.goto('http://damage.test/')
  await page.addScriptTag({content:assets[0].output[0].code})
  await page.evaluate(actor=>{
    globalThis.notices=[];globalThis.dice=0
    actor.getFlag=(_namespace,key)=>key==='cleanupRevision'?'scene-2':undefined
    globalThis.fromUuidSync=()=>actor
    globalThis.ui={notifications:{error:text=>globalThis.notices.push(text)}}
    globalThis.game={settings:{get:()=>({colorScheme:{applications:'light'}})},combats:[]}
    globalThis.Roll=class {
      async evaluate(){globalThis.dice++;this.total=32;return this}
      async toMessage(data){globalThis.posted=data.flags.mutts.rollCard}
    }
    globalThis.ChatMessage={getSpeaker:()=>({alias:'Mara'})}
    const damage=type=>({id:type,label:type,category:'Damage',variables:[]})
    globalThis.entry={name:'Strike',id:'strike',function:'Action',tags:[{id:'range',category:'Range',label:'1',variables:[]},...['Fire','Cold'].map(damage),{id:'attack',category:'Effect',label:'Attack',variables:[]}]}
    globalThis.base=60
    globalThis.rollUI.rollDialog({...actor,documentName:'Actor',uuid:'Actor.mara'},'Strike',
      (_context,_extras,id)=>({entry:globalThis.entry,base:globalThis.base,total:globalThis.base+(id==='Fire'?10:0),modifiers:[],
        profile:{fn:'Action',tags:[],effects:[],costs:[],improvement:null}}))
  },newActor('character','Mara'))
  const form=page.locator('dialog form'),roll=page.getByRole('button',{name:'Roll D100'})
  assert.equal(await roll.isDisabled(),true)
  await form.evaluate(node=>node.requestSubmit())
  assert.equal(await page.evaluate(()=>globalThis.dice),0)
  const header=page.locator('.mutts-tag-row .tag')
  assert.deepEqual(await header.allTextContents(),['Action','Attack','Cold','Fire','1'])
  assert.deepEqual(await page.locator('.mutts-damage-choices button').allTextContents(),['Cold','Fire'])
  await page.getByRole('button',{name:'Fire',exact:true}).click()
  assert.deepEqual(await header.allTextContents(),['Action','Attack','Cold','Fire','1'])
  await page.evaluate(()=>globalThis.entry.tags.push({id:'Acid',label:'Acid',category:'Damage',variables:[]}))
  await roll.click()
  assert.equal(await roll.isDisabled(),true)
  await page.getByRole('button',{name:'Cold',exact:true}).click()
  await page.evaluate(()=>globalThis.base=64)
  await roll.click()
  assert.equal(await page.evaluate(()=>globalThis.dice),0)
  assert.equal(await page.locator('.prompt-total b').innerText(),'64')
  const difficulty=page.getByRole('spinbutton',{name:'Difficulty Modifier',exact:true})
  assert.equal(await page.locator('.prompt-modifiers').getAttribute('open'),null)
  assert.equal(await difficulty.inputValue(),'0')
  const decrease=page.getByRole('button',{name:'Decrease Difficulty Modifier'})
  const increase=page.getByRole('button',{name:'Increase Difficulty Modifier'})
  await decrease.click()
  assert.equal(await difficulty.inputValue(),'-1')
  assert.equal(await page.locator('.prompt-total b').innerText(),'63')
  await increase.click()
  await increase.click()
  assert.equal(await difficulty.inputValue(),'1')
  assert.equal(await page.locator('.prompt-total b').innerText(),'65')
  await difficulty.fill('5')
  assert.equal(await page.locator('.prompt-total b').innerText(),'69')
  await difficulty.fill('-10')
  assert.equal(await page.locator('.prompt-total b').innerText(),'54')
  await page.getByText('Roll Modifiers',{exact:true}).click()
  assert.equal(await page.locator('.prompt-roll-breakdown .pool').filter({hasText:'Difficulty Modifier'}).locator('b').innerText(),'-10')
  await page.getByText('Roll Modifiers',{exact:true}).click()
  await difficulty.press('Enter')
  await page.waitForFunction(()=>Boolean(globalThis.posted)||globalThis.notices.length>2)
  assert.equal(await page.evaluate(()=>globalThis.notices.length),2,JSON.stringify(await page.evaluate(()=>globalThis.notices)))
  const {posted,dice}=await page.evaluate(()=>({posted:globalThis.posted,dice:globalThis.dice}))
  assert.equal(dice,1)
  assert.equal(posted.sceneRevision,'scene-2')
  assert.equal(posted.total,54)
  assert.equal(posted.degrees,22)
  assert.equal(posted.declaredDamageId,'Cold')
  assert.deepEqual(posted.displayTags,['Attack','Cold','1'])
  assert.equal(posted.damageIndex,1)
  assert.deepEqual(posted.effects.map(effect=>effect.label),['Cold Damage'])
})

test('One Damage Tag, calculated Roll Mode, and loss of the selected token while choosing',async t=>{
  const [asset]=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/roll.js',import.meta.url)),name:'rollUI',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  page.setDefaultTimeout(12000)
  await page.route('https://roll.test/',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}))
  await page.goto('https://roll.test/')
  await page.addScriptTag({content:asset.output[0].code})
  await page.evaluate(data=>{
    const actor={...data,documentName:'Actor',name:'Mara',uuid:'Actor.mara',getFlag:()=>null,isOwner:true}
    const tokens=['Mara','East','West'].map((name,i)=>({name,uuid:'Token.'+name,getFlag:()=>null,
      actor:i?{uuid:'Actor.'+name}:actor}))
    const combat={id:'fight',started:true,round:2,combatants:tokens.map(token=>({token,actor:token.actor}))}
    globalThis.game={user:{isGM:true},settings:{get:()=>({colorScheme:{applications:'dark'}})},combats:[combat],combat}
    globalThis.ui={notifications:{error:text=>globalThis.failed=text}}
    globalThis.canvas={scene:{tokens}}
    globalThis.fromUuidSync=id=>id===actor.uuid?actor:tokens.find(r=>r.uuid===id)
    const entry={name:'Bite',id:'strike',function:'Action',tags:[{id:'pierce',label:'Piercing',category:'Damage',variables:[]}]}
    globalThis.rollUI.rollDialog(actor,'Bite',()=>({entry,base:82,total:82,modifiers:[],
      profile:{fn:'Action',lucky:true,tags:[],effects:[],costs:[]}}))
  },newActor('character','Mara'))
  assert.equal(await page.locator('.mutts-tag-row').getByText('Piercing').count(),1)
  assert.equal(await page.getByText('Piercing',{exact:true}).count(),1)
  assert.equal(await page.getByText('Choose Damage').count(),0)
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('Edit Situational Modifier')
  await click('Disadvantage')
  assert.equal(await page.locator('.mode-summary b').innerText(),'Ordinary')
  assert.equal(await page.locator('.roll-options').isVisible(),false)
  await click('Choose Targets')
  await page.getByRole('checkbox',{name:'East'}).check()
  await page.evaluate(()=>{
    globalThis.canvas.scene.tokens.splice(1,1)
    globalThis.document.querySelector('dialog[data-scene-recipients]').dispatchEvent(new globalThis.Event('mutts-recipients-changed'))
  })
  assert.equal(await page.getByText('0 of 1 Selected').count(),1)
  await page.getByRole('checkbox',{name:'West'}).check()
  await click('Confirm')
  assert.equal(await page.locator('.fixed-context .roll-value').first().innerText().then(s=>s.includes('Targeting Others')),true)
  assert.equal(await page.getByRole('combobox',{name:'Roll Context'}).count(),0)
})

test('Remove targeting uses Combat Zone coverage in the Foundry picker and the paid declaration',async t=>{
  const {tag}=await import('../../../companion/tests/activation-fixture.ts')
  const [asset]=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/roll-targets.js',import.meta.url)),name:'targetUI',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  page.setDefaultTimeout(6000)
  await page.route('https://roll.test/',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}))
  await page.goto('https://roll.test/')
  await page.addScriptTag({content:asset.output[0].code})
  await page.evaluate(({data,tags})=>{
    const actor={...data,documentName:'Actor',name:'Mara',uuid:'Actor.mara',getFlag:()=>null,isOwner:true}
    const tokens=['Mara','West','East','Cloud','Fire'].map((name,i)=>({
      name,uuid:'Token.'+name,getFlag:()=>null,flags:{mutts:{zone:[1,2,4][i]}},
      actor:i===0?actor:{uuid:'Actor.'+name,...(i>=3&&{type:'environment',system:{interactible:true,coverage:i===3?{2:true,4:true}:{4:true}}})},
    }))
    const combat={id:'fight',started:true,round:3,combatants:tokens.slice(0,3).map(token=>({token,actor:token.actor}))}
    globalThis.game={user:{isGM:true},settings:{get:()=>({colorScheme:{applications:'dark'}})},combat}
    globalThis.ui={notifications:{error:text=>globalThis.failed=text}}
    globalThis.canvas={scene:{tokens}}
    globalThis.fromUuidSync=id=>id===actor.uuid?actor:tokens.find(r=>r.uuid===id)
    const entry={name:'Gust',id:'gust',function:'Action',tags}
    const profile={fn:'Action',effects:[{action:'remove'}],tags:[]}
    const args=[profile,false,false,entry]
    const picker=globalThis.targetUI.rollTargets(actor,()=>picker.render(...args),false,'Action')
    globalThis.document.body.append(picker.area)
    picker.render(...args)
    globalThis.readTargets=()=>picker.read(...args).targets
  },{data:newActor('character','Mara'),tags:[tag('effect.remove-bane'),tag('range.any'),tag('unique.explosive-n',{N:'1'})]})
  const box=name=>page.getByRole('checkbox',{name,exact:true})
  await page.getByRole('button',{name:'Choose Targets'}).click()
  await box('Cloud · Zone 2').click()
  assert.equal(await box('West').isChecked(),true)
  assert.equal(await box('East').isDisabled(),true)
  assert.equal(await box('Fire').isDisabled(),true)
  await box('West').click()
  await box('East').click()
  assert.equal(await box('Cloud').isChecked(),true)
  assert.equal(await box('Fire').isChecked(),true)
  await page.getByRole('button',{name:'Confirm'}).click()
  const targets=await page.evaluate(()=>globalThis.readTargets())
  assert.deepEqual(targets.map(r=>r.label),['Cloud','East','Fire'])
  assert.equal(targets.filter(r=>r.environment).length,2)
})

test('Untracked table rolls share one row of outcomes in chat and the reopened prompt',async t=>{
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/resolution.js',import.meta.url)),name:'reviewUI',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent(`<div class="chat-message"><article class="mutts-chat" style="width:245px"></article></div>
    <dialog open class="mutts-prompt"><article class="mutts-chat" style="width:379px"></article></dialog>`)
  for(const name of ['mutts','chat']){
    await page.addStyleTag({path:fileURLToPath(new URL('../../public/'+name+'.css',import.meta.url))})
  }
  await page.addScriptTag({content:assets[0].output[0].code})
  for(const mixed of [false,true]){
    await page.evaluate(mixed=>{
      globalThis.game={user:{isGM:true},messages:[],combats:[]}
      globalThis.canvas={scene:{tokens:[]}}
      globalThis.ui={notifications:{error:text=>globalThis.document.body.append(text)}}
      const rollCard={eventScope:'table',effects:[{action:'damage'}],declaredTargets:[],costReceipt:'1 AP'}
      if(mixed)rollCard.effects.push({action:'move'})
      const message={id:'table1',flags:{mutts:{rollCard}},isAuthor:true,canUserModify:()=>true,
        getFlag:(_ns,k)=>message.flags.mutts[k],
        update:changes=>{
          rollCard.tableOutcome=changes['flags.mutts.rollCard.tableOutcome']
          render()
        }}
      const render=()=>globalThis.document.querySelectorAll('.mutts-chat').forEach(card=>{
        card.replaceChildren(globalThis.reviewUI.resolutionView(message,rollCard))
      })
      render()
      render()
    },mixed)
    const outcomes=mixed?['Failure','Mixed','Success']:['Failure','Success']
    for(const surface of ['.chat-message','dialog']){
      const section=page.locator(surface+' [data-resolution-pending]')
      const buttons=section.getByRole('button')
      assert.deepEqual(await buttons.allTextContents(),outcomes)
      const box=await section.boundingBox()
      const width=(box.width-6*(outcomes.length-1))/outcomes.length
      const first=await buttons.first().boundingBox()
      for(const i of outcomes.keys()){
        const button=await buttons.nth(i).boundingBox()
        assert.equal(button.y,first.y)
        assert.equal(button.height,32)
        assert.ok(Math.abs(button.width-width)<0.1)
        assert.ok(Math.abs(button.x-box.x-i*(width+6))<0.1)
      }
    }
    const outcome=mixed?'Mixed':'Failure'
    await page.locator(mixed?'dialog':'.chat-message').getByRole('button',{name:outcome}).click()
    await page.locator('[data-resolution-pending]').first().waitFor({state:'detached'})
    assert.equal(await page.getByText('Resolved at the Table · '+outcome).count(),2)
  }
})
