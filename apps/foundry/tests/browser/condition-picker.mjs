import assert from 'node:assert/strict'
import process from 'node:process'
import {URL,fileURLToPath} from 'node:url'
import {test} from 'node:test'
import {build} from 'vite'
import {chromium} from 'playwright'

test('Changing a named Boon clears its binding and keeps source, duration and amount for re-review',async t=>{
  const bundle=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/condition-picker.js',import.meta.url)),name:'conditionUI',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.route('https://picker.test/',r=>r.fulfill({body:'<main></main>',contentType:'text/html'}))
  await page.goto('https://picker.test/')
  await page.addScriptTag({content:bundle[0].output[0].code})
  await page.evaluate(()=>{
    globalThis.game={user:{isGM:true},settings:{get:()=>({colorScheme:{applications:'light'}})}}
    globalThis.beforeMagnitude=0
    globalThis.conditionUI.openConditionDialog('Boon','Mara Vale',()=>({targets:[],sources:['Field Training'],effects:[]}),
      data=>({before:globalThis.beforeMagnitude,after:data.magnitude,baseline:data.fixed?data.magnitude:null,rows:[],caption:'First Source'}),
      async(data,validate)=>{validate();globalThis.applied=data})
  })
  assert.equal(await page.getByLabel('Search Boons').count(),1)
  await page.locator('[data-condition="condition.boon.z"]').click()
  await page.getByLabel('Condition Name').fill('Beacon')
  await page.getByLabel('Source',{exact:true}).fill('Field Training')
  await page.getByLabel('Duration').selectOption('static')
  await page.getByRole('button',{name:'Final DoS'}).click()
  await page.getByRole('spinbutton',{name:'Final DoS'}).fill('12')
  await page.getByRole('button',{name:'Change'}).click()
  await page.getByLabel('Search Boons').fill('Regenerate')
  await page.locator('[data-condition="condition.boon.regenerate"]').click()
  assert.equal(await page.getByLabel('Condition Name').count(),0)
  assert.match(await page.locator('.condition-baseline').innerText(),/3$/)
  await page.evaluate(()=>{globalThis.beforeMagnitude=2})
  await page.getByRole('button',{name:'Apply Regenerate'}).click()
  assert.match(await page.getByRole('alert').innerText(),/Sources changed/)
  assert.equal(await page.evaluate(()=>globalThis.applied),undefined)
  await page.getByRole('button',{name:'Apply Regenerate'}).click()
  assert.deepEqual(await page.evaluate(()=>globalThis.applied),{definitionId:'condition.boon.regenerate',source:'Field Training',magnitude:3,fixed:true})
})

test('Inactivate locks the source editor on open and on Save, but leaves the name editable',async t=>{
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {emptySheet}=await import('@mutts/core/domain/sheet')
  const bundle=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/effect-panel.js',import.meta.url)),name:'panel',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent('<main></main><dialog></dialog>')
  await page.addScriptTag({content:bundle[0].output[0].code})
  await page.evaluate(({pin,sheet})=>{
    const dialog=globalThis.document.querySelector('dialog')
    const source={id:'fortune',source:'Charm',name:'Fortune',kind:'Boon',active:true,current:3,static:false,baseline:null,
      catalog:{...pin,definitionId:'condition.boon.fortune'}}
    const blocker=id=>({...source,id,name:'Inactivate X',variable:'Fortune',kind:'Bane',catalog:{...pin,definitionId:'condition.bane.inactivate-x'}})
    globalThis.live=[source,blocker('first'),blocker('second')]
    globalThis.panel.effectsPage(globalThis.document.querySelector('main'),{
      sheet,state:{effects:[source]},liveEffects:()=>globalThis.structuredClone(globalThis.live),
      disclosures:{isOpen:()=>true,setOpen(){}},getDialog:()=>dialog,
      modal:(_,html)=>{dialog.innerHTML=html;dialog.showModal()},refresh(){},
      save:async effects=>{globalThis.saved=effects[0]},
    })
  },{pin:conditionPin,sheet:emptySheet()})
  const edit=page.getByRole('button',{name:'Edit Source: Charm'})
  const magnitude=page.getByLabel('Current Magnitude')
  const save=page.getByRole('button',{name:'Save Changes'})
  await edit.click()
  assert.ok(await magnitude.isDisabled())
  await page.getByLabel('Source Name').fill('Lucky Charm')
  await save.click()
  assert.equal(await page.evaluate(()=>globalThis.saved.source),'Lucky Charm')
  await page.evaluate(()=>{globalThis.second=globalThis.live.pop()})
  await edit.click()
  assert.ok(await magnitude.isDisabled())
  await page.getByRole('button',{name:'Cancel'}).click()
  await page.evaluate(()=>{globalThis.live.pop()})
  await edit.click()
  await magnitude.fill('12')
  await page.evaluate(()=>{globalThis.live.push(globalThis.second)})
  await save.click()
  assert.ok(await magnitude.isDisabled())
  assert.equal(await magnitude.inputValue(),'3')
  assert.match(await page.getByRole('status').innerText(),/frozen/)
  assert.equal(await page.evaluate(()=>globalThis.saved.current),3)
})

// Banes · Disable X. The action requires at least one reducible personal source.
test('Only a reducible Disable source offers AP spending',async t=>{
  const {tag}=await import('../../../companion/tests/activation-fixture.ts')
  const {conditionPin}=await import('@mutts/core/library/official-rules')
  const {emptySheet}=await import('@mutts/core/domain/sheet')
  const bundle=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/effect-panel.js',import.meta.url)),name:'panel',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.setContent('<main></main><dialog></dialog>')
  await page.addScriptTag({content:bundle[0].output[0].code})
  const sheet=emptySheet()
  sheet.flaws=[{id:'vow',name:'Vow',bane:tag('flaw-bane.disable-x',{X:'Jab'}),tags:[tag('flaw.permanent')]}]
  const source={id:'auto:vow/'+sheet.flaws[0].bane.id,source:'Vow',name:'Disable X',kind:'Bane',variable:'Jab',
    active:true,current:5,static:true,baseline:5,automatic:true,catalog:{...conditionPin,definitionId:'condition.bane.disable-x'}}
  const environment={...source,id:'zone',environment:true}
  const hex={...source,id:'hex',source:'Hex',static:false,automatic:false,current:3,baseline:null}
  for(const effects of [[source],[environment],[source,environment],[source,hex]]){
    await page.evaluate(({sheet,effects})=>{
      globalThis.panel.effectsPage(globalThis.document.querySelector('main'),{
        sheet,state:{effects},disclosures:{isOpen:()=>true,setOpen(){}},
        assist:({label})=>globalThis.document.createTextNode(label),
      })
    },{sheet,effects})
    assert.equal((await page.locator('main').innerText()).includes('Spend 1 AP to Reduce'),effects.includes(hex))
  }
})
