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
  assert.equal(await page.locator('.builder-tag').isVisible(), true)
  assert.equal(await page.locator('.builder-tag').getAttribute('aria-expanded'), 'false')
  const search = page.locator('input[type=search]')
  await search.fill('Attack')
  assert.equal(await page.locator('.builder-option strong').first().innerText(), 'Attack')
  assert.equal(await page.locator('.builder-option details[open]').count(), 0)
  await search.clear()
  assert.equal(await option('Fire').getByRole('button',{name:'Add',exact:true}).isEnabled(),true)
  await page.getByRole('button',{name:'Close Tag Selection'}).click()
  assert.equal(await page.locator('.builder-tag').getAttribute('aria-expanded'),'false')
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
    assert.equal(await option(fixed).getByRole('button',{name:'Added',exact:true}).isDisabled(),true)
    await page.getByRole('button',{name:'Close Tag Selection'}).click()
    await page.getByRole('button',{name:'Remove Tag'}).click()
    await open()
    assert.equal(await option(fixed).getByRole('button',{name:'Add',exact:true}).isEnabled(),true)
    await option(variable).getByRole('button',{name:'Add',exact:true}).click()
    await open()
    await option(variable).getByRole('button',{name:'Add Another'}).click()
    assert.equal(await page.locator('.builder-tag').count(),2)
  }

  for(const inherited of ['flaw.inherited','flaw.inherited-only',null]){
    const result=await page.evaluate(inherited=>{
      const panel=globalThis.document.querySelector('main')
      panel.replaceChildren()
      const make=id=>globalThis.tagUI.tagInstance(globalThis.tagUI.definitions.find(({def})=>def.id===id))
      const skill={id:globalThis.crypto.randomUUID(),name:'Only Light',function:'Action',tags:[make('unique.shared-only')]}
      const when=make('flaw.n-when-x')
      when.whenTarget={kind:'Skill',id:skill.id}
      when.variables=[{name:'N',value:'6'},{name:'X',value:skill.name}]
      const entry={tags:inherited?[make(inherited),when]:[when],bane:null}
      globalThis.tagUI.tagEditor(panel,entry,()=>{},[],{open:when.id},true,false,[],true,[skill])
      return {missing:panel.textContent.includes('Review the missing Skill.'),
        listed:[...panel.querySelectorAll('datalist option')].some(o=>o.value===skill.name)}
    },inherited)
    assert.deepEqual(result,{missing:!inherited,listed:Boolean(inherited)})
  }
})
