// Run with node --test apps/foundry/tests/browser/build-focus.mjs.
import { test } from 'node:test'
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

test('typing BP retains digit order and focus across sheet replacements',async () => {
  const browser=await chromium.launch({executablePath:process.env.MUTTS_CHROMIUM_PATH})
  try {
    const page=await browser.newPage()
    await page.route('http://sheet.test/',route=>route.fulfill({
      contentType:'text/html',body:'<main></main><template><div class="mutts-desk"><section class="mutts-pane"><label>BP<input type="number" data-build-path="sheet.health.buildPoints"></label></section></div></template>'
    }))
    for (const module of ['sheet-state.js','wealth-input.js']) {
      await page.route('http://sheet.test/'+module,route=>route.fulfill({
        contentType:'text/javascript',path:fileURLToPath(new URL('../../src/'+module,import.meta.url))
      }))
    }
    await page.goto('http://sheet.test/')
    await page.evaluate(async()=>{
      const {replaceSheet}=await import('/sheet-state.js')
      const content=globalThis.document.querySelector('main')
      const render=value=>{
        const root=globalThis.document.querySelector('template').content.cloneNode(true).firstElementChild
        root.querySelector('input').value=value
        replaceSheet(content,root,0)
      }
      render('')
      content.addEventListener('input',e=>render(e.target.value))
    })
    const bp=page.getByRole('spinbutton',{name:'BP'})
    await bp.pressSequentially('123')
    assert.equal(await bp.inputValue(),'123')
    assert.equal(await bp.evaluate(el=>el===globalThis.document.activeElement),true)
  } finally {await browser.close()}
})

test('Independent AP drafts stay on the focused pool through a sheet refresh', async () => {
  const browser = await chromium.launch({executablePath: process.env.MUTTS_CHROMIUM_PATH})
  try {
    const page = await browser.newPage()
    await page.route('http://sheet.test/', route => route.fulfill({
      contentType:'text/html', body:'<main></main>'
    }))
    for (const module of ['sheet-state.js','wealth-input.js']) {
      await page.route('http://sheet.test/'+module,route=>route.fulfill({
        contentType:'text/javascript',path:fileURLToPath(new URL('../../src/'+module,import.meta.url))
      }))
    }
    await page.goto('http://sheet.test/')
    const balances = await page.evaluate(async () => {
      const {replaceSheet} = await import('/sheet-state.js')
      const content = globalThis.document.querySelector('main')
      function render() {
        const root = globalThis.document.createElement('div')
        root.className = 'mutts-desk'
        root.innerHTML = '<section class="mutts-pane"><input type="number" data-balance="ap" value="2"><input type="number" data-balance="ap" data-parent-ap value="2"></section>'
        replaceSheet(content,root,0)
      }
      render()
      const pools = ['input:not([data-parent-ap])','input[data-parent-ap]']
      return pools.map((selector,index) => {
        const input = content.querySelector(selector)
        input.focus()
        input.value = String(5 + index)
        render()
        return [...pools.map(s=>content.querySelector(s).value), globalThis.document.activeElement.matches(selector)]
      })
    })
    assert.deepEqual(balances,[['5','2',true],['2','6',true]])
  } finally { await browser.close() }
})
