import assert from 'node:assert/strict'
import process from 'node:process'
import {test} from 'node:test'
import {fileURLToPath,URL} from 'node:url'
import {build} from 'vite'
import {chromium} from 'playwright'

test('Tag Selection closes on add and offers additional copies only for variable Tags within the entry limits',async t=>{
  const assets=await build({configFile:false,logLevel:'silent',build:{write:false,lib:{
    entry:fileURLToPath(new URL('../../src/tag-editor.js',import.meta.url)),name:'tagUI',formats:['iife']}}})
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  await page.route('http://localhost/',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}))
  await page.goto('http://localhost/')
  await page.addScriptTag({content:assets[0].output[0].code})
  const open=()=>page.getByRole('button',{name:'+ Add Tag',exact:true}).click()
  const option=name=>page.locator('.builder-option').filter({has:page.getByText(name,{exact:true})})
  await page.evaluate(()=>{
    globalThis.tagUI.tagEditor(globalThis.document.querySelector('main'),{function:'Action',tags:[]},()=>{},[],{},true,true)
  })
  await open()
  assert.equal(await option('Fire').count(),0)
  assert.equal(await option('Shared').count(),0)
  assert.equal(await page.getByLabel('Category',{exact:true}).locator('option[value="Damage"]').count(),0)
  await option('Attack').getByRole('button',{name:'Add',exact:true}).click()
  await open()
  assert.equal(await option('Fire').getByRole('button',{name:'Add',exact:true}).isEnabled(),true)
  await page.getByRole('button',{name:'Close Tag Selection'}).click()
  await page.locator('.builder-tag').click()
  const trash=page.getByRole('button',{name:'Remove Tag: Attack',exact:true})
  assert.equal(await page.locator('.builder-tag').getAttribute('aria-expanded'),'false')
  assert.equal(await trash.innerText(),'')
  await trash.press('Enter')
  assert.equal(await page.locator('.builder-tag').count(),0)
  assert.equal(await page.getByRole('button',{name:'+ Add Tag'}).evaluate(node=>node===node.ownerDocument.activeElement),true)
  await open()
  assert.equal(await option('Fire').count(),0)
  // Skill Tags → Restriction Tags. Missing N and table approval are independent.
  await page.evaluate(()=>{
    const panel=globalThis.document.querySelector('main')
    panel.replaceChildren()
    const tag=globalThis.tagUI.tagInstance(globalThis.tagUI.definitions.find(({def})=>def.id==='restriction.charges'))
    tag.variables=[] // An older imported Tag can omit its variable entirely.
    const update=globalThis.tagUI.tagEditor(panel,{function:'Action',tags:[tag]},()=>update([]),[],{open:tag.id},true)
  })
  const summary=page.locator('.builder-tag'),approval=page.getByRole('checkbox',{name:'Approved Cost'})
  assert.match(await summary.innerText(),/Needs Value · Needs Approval/)
  assert.equal(await approval.isDisabled(),true)
  await page.getByLabel('N · Whole Number').fill('3')
  assert.doesNotMatch(await summary.innerText(),/Needs Value/)
  await approval.check()
  assert.doesNotMatch(await summary.innerText(),/Needs Approval/)
  await summary.click()
  await summary.click()
  assert.equal(await approval.isChecked(),true)
  await approval.uncheck()
  assert.match(await summary.innerText(),/Needs Approval/)
  for(const [fn,fixed,variable] of [['Action','N Free','Use N X'],['Flaw','Inherited','N On X']]){
    await page.evaluate(fn=>{
      const panel=globalThis.document.querySelector('main')
      panel.replaceChildren()
      globalThis.tagUI.tagEditor(panel,{tags:[],...(fn==='Flaw'?{bane:null}:{function:fn})},()=>{},[],{},true)
    },fn)
    await open()
    await option(fixed).getByRole('button',{name:'Add',exact:true}).click()
    assert.equal(await page.getByText('Tag Library',{exact:true}).count(),0)
    await open()
    assert.equal(await option(fixed).getByRole('button',{name:'Add',exact:true}).isDisabled(),true)
    assert.equal(await option(fixed).getByText('Already Added').count(),1)
    await page.getByRole('button',{name:'Close Tag Selection'}).click()
    await page.getByRole('button',{name:'Remove Tag'}).click()
    await open()
    assert.equal(await option(fixed).getByRole('button',{name:'Add',exact:true}).isEnabled(),true)
    await option(variable).getByRole('button',{name:'Add',exact:true}).click()
    await open()
    await option(variable).getByRole('button',{name:'Add Another'}).click()
    assert.equal(await page.locator('.builder-tag').count(),2)
  }
})
