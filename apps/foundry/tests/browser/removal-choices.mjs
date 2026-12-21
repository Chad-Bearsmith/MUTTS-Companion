import assert from 'node:assert/strict'
import test from 'node:test'
import process from 'node:process'
import { URL, fileURLToPath } from 'node:url'
import { build } from 'vite'
import { chromium } from 'playwright'

// SRD · Selections, Multiremoval, Automatic, Delay. No GM client or Observer access.
test('Players choose eligible conditions on visible tokens and lock them on use or on resolution', async (t) => {
  const entry = fileURLToPath(new URL('../../src/removal.js', import.meta.url))
  const [asset] = await build({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, lib: { entry, name: 'surface', formats: ['iife'] } },
  })
  const browser = await chromium.launch({ executablePath: process.env.MUTTS_CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.route('https://review.test/', (route) =>
    route.fulfill({ body: '<main></main>', contentType: 'text/html' }),
  )
  await page.goto('https://review.test/')
  await page.addScriptTag({ content: asset.output[0].code })
  await page.evaluate(() => {
    const tokens = ['East', 'West'].map((name) => ({
      uuid: 'Scene.s.Token.' + name,
      name,
      getFlag: () => null,
      object: { isVisible: true },
      actor: { isOwner: false, uuid: 'Actor.' + name, testUserPermission: () => false },
    }))
    globalThis.game = { user: { id: 'player' } }
    globalThis.canvas = { scene: { tokens } }
    globalThis.ui = { notifications: { error: (text) => (globalThis.notice = text) } }
    const effects = ['Blind', 'Fatigue', 'Hidden'].map((name, i) => ({
      id: name,
      name,
      active: true,
      current: i + 5,
      kind: i === 2 ? 'Boon' : 'Bane',
      source: 'Private',
    }))
    const scope = () => ({ state: { effects } })
    const targets = tokens.map((t) => ({
      label: t.name,
      target: t.uuid,
      doc: { uuid: t.uuid, isOwner: false },
    }))
    const roll = { effects: [{ action: 'heal' }, { action: 'remove', removeKind: 'Bane' }] }
    const show = (node) => globalThis.document.querySelector('main').replaceChildren(node)
    globalThis.start = (options) => {
      const draw = () => picker.render({ ...roll, ...options }, targets, false)
      const picker = globalThis.surface.removalDeclaration({ uuid: 'Actor.hero' }, scope, draw)
      draw()
      show(picker.area)
      globalThis.finish = () => picker.snapshot('1234567890ABCDEF', targets, ['east', 'west'])
    }
    globalThis.late = () => {
      const msg = {
        id: '1234567890ABCDEF',
        getFlag: () => null,
        setFlag: (_, key, ids) => (globalThis.locked = { key, ids }),
      }
      show(
        globalThis.surface.confirmRemovals(
          msg,
          { ...roll, delay: { targets: 'later' } },
          'east',
          1,
          targets[0].doc,
          scope,
        ),
      )
      globalThis.change = () => effects[0].current++
    }
  })
  const check = (name) => page.getByRole('checkbox', { name, exact: true })
  const finish = async (counts) => {
    const result = await page.evaluate(() => globalThis.finish())
    assert.deepEqual(
      Object.values(result).map((row) => row[1].length),
      counts,
    )
    assert.doesNotMatch(JSON.stringify(result), /Blind|Fatigue|Hidden|Private|Actor|Token/)
    assert.doesNotMatch(await page.locator('main').innerText(), /Hidden|Private|Actor|Token/)
  }
  await page.evaluate(() => globalThis.start({}))
  await check('East · Blind').check()
  await check('East · Fatigue').check()
  assert.equal(await check('East · Blind').isChecked(), false)
  await finish([1, 0])
  await page.evaluate(() => globalThis.start({ multiremoval: true }))
  await check('East · Blind').check()
  await check('East · Fatigue').check()
  await check('West · Fatigue').check()
  await finish([2, 1])
  await page.evaluate(() => globalThis.start({ automatic: true }))
  assert.equal(await page.locator('input:checked:disabled').count(), 4)
  await finish([2, 2])
  await page.evaluate(() => globalThis.late())
  await check('Blind').check()
  await page.evaluate(() => globalThis.change())
  const confirm = page.getByRole('button', { name: 'Confirm Selections' })
  await confirm.click()
  await page.waitForFunction(() => globalThis.notice?.includes('Review the current conditions'))
  assert.equal(await page.evaluate(() => globalThis.locked), undefined)
  await confirm.click()
  await page.waitForFunction(() => globalThis.locked)
  const locked = await page.evaluate(() => globalThis.locked)
  assert.equal(locked.key, 'removals.east.1')
  assert.equal(locked.ids.length, 1)
  assert.match(locked.ids[0], /^[a-f0-9]{16}$/)
})
