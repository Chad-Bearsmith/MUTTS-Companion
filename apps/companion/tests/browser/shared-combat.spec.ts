import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'

// Run with the Companion pointed at a local combat Worker. Both clients have isolated browser storage.
test.skip(!process.env.MUTTS_SHARED_TEST_URL, 'Requires the shared encounter service.')
test('two seats run initiative and resolve a paid Skill on one numbered enemy', async ({browser}) => {
  test.setTimeout(120000)
  const gm = await browser.newPage({viewport:{width:1024,height:800}})
  const player = await browser.newPage({viewport:{width:320,height:800}})
  const url = process.env.MUTTS_SHARED_TEST_URL!
  async function seed(page: Page, name: string, type: string, lines: string[]) {
    await page.goto(url)
    await page.getByLabel('Import TXT Sheets', {exact:true}).setInputFiles({name:name+'.txt', mimeType:'text/plain',
      buffer:Buffer.from([name, ...lines].join('\n'))})
    await page.getByRole('combobox',{name:'Sheet Type',exact:true}).selectOption(type)
    await page.getByRole('button',{name:'Import 1 Sheet',exact:true}).click()
    await page.getByRole('link',{name:'Sheet Library',exact:true}).click()
    await page.getByRole('link',{name:'Combat Tracker',exact:true}).click()
  }
  await seed(gm,'Stone Hound [F Rank]','enemy',['• 50 Health','• 45 Stamina'])
  await seed(player,'Rowan [F Rank]','character',['• 50 Health','• 55 Stamina','• 55 Wear Down [Action] – [Attack] [Fatigue] [Exhausting 2] [3 Charges] [0]',
    '• 45 Sweep [Action] – [Attack] [2 Targets] [0]'])
  const button = (p: Page, name: string) => p.getByRole('button',{name,exact:true})
  await button(gm,'Shared Combat').click()
  await button(gm,'Host Encounter').click()
  await button(gm,'Invite Players').click()
  const invite = await gm.getByLabel('Player Invite Link').inputValue()
  const frames: string[] = []
  let requests = 0
  player.on('websocket', ws => {
    if (new URL(ws.url()).pathname.startsWith('/rooms/')) ws.on('framereceived', f => frames.push(String(f.payload)))
  })
  player.on('request', req => { if (new URL(req.url()).pathname.startsWith('/rooms/')) requests++ })
  await button(gm,'+ Add Enemies').click()
  await gm.getByLabel('Quantity').fill('2')
  await gm.getByLabel('Initiative',{exact:true}).fill('12')
  await button(gm,'Add to Combat').click()
  await expect(gm.locator('.shared-row')).toHaveCount(2)
  await player.goto(invite)
  await button(player,'Join with Character').click()
  await player.getByLabel('Initiative',{exact:true}).fill('20')
  await button(player,'Join Encounter').click()
  await expect(gm.locator('.shared-row')).toHaveCount(3)
  await expect(button(player,'Edit Initiative')).toHaveCount(0)
  await expect.poll(() => frames.some(frame => 'ready' in JSON.parse(frame))).toBe(true)
  const idleRequests = requests, idleFrames = frames.length
  // A visible player must remain silent across two former polling intervals.
  await new Promise(resolve => setTimeout(resolve, 6500))
  expect(requests).toBe(idleRequests)
  expect(frames.length).toBe(idleFrames)
  await button(gm,'Edit Initiative').click()
  await gm.getByRole('checkbox',{name:'Surprise Turn for Rowan [F Rank]'}).check()
  await button(gm,'Save Initiative').click()
  await player.context().setOffline(true)
  await expect(player.getByRole('status')).toContainText('Offline')
  await button(gm,'Start Combat').click()
  await expect(gm.locator('.shared-turn')).toContainText('Rowan')
  await player.context().setOffline(false)
  await expect(player.locator('.shared-turn')).toContainText('Rowan')
  for (let i=0;i<3;i++) await button(gm,'Next Turn').click()
  await expect(player.locator('.shared-turn')).toContainText('Surprise')
  await button(gm,'Next Turn').click()
  await expect(player.locator('.shared-turn')).toContainText('Normal Round')
  const turns = frames.map(f => JSON.parse(f)).filter(msg => msg.put?.some(([key]: [string]) => key === 'turn'))
  expect(turns.some(msg => msg.put.length === 1 && !msg.remove.length)).toBe(true)
  await player.getByRole('link',{name:/Rowan.*Character/}).click()
  const ap = player.getByLabel('Action Points',{exact:true})
  await ap.fill('3')
  const card = player.locator('.skill-card').filter({hasText:'Wear Down'})
  await card.locator('.sheet-item > summary').click()
  await button(player,'Use Skill').click()
  await player.getByRole('combobox',{name:'Target',exact:true}).selectOption({label:'Stone Hound [F Rank] 2'})
  await button(player,'Pay Cost').click()
  await expect(ap).toHaveValue('1')
  await button(player,'Resolve Later').click()
  await player.reload()
  await card.locator('.sheet-item > summary').click()
  await button(player,'Resolve Effect').click()
  await player.getByLabel('Magnitude',{exact:true}).fill('3')
  await button(player,'Apply Bane').click()
  await expect(card.getByRole('status')).toContainText('Stone Hound [F Rank] 2')
  await expect(ap).toHaveValue('1')
  const sweep = player.locator('.skill-card').filter({hasText:'Sweep'})
  await sweep.locator('.sheet-item > summary').click()
  await sweep.getByRole('button',{name:'Use Skill',exact:true}).click()
  for (const n of [1,2]) await sweep.getByRole('checkbox',{name:'Stone Hound [F Rank] ' + n,exact:true}).check()
  await sweep.getByRole('button',{name:'Pay Cost',exact:true}).click()
  await expect(sweep.getByRole('status')).toContainText('Stone Hound [F Rank] 1, Stone Hound [F Rank] 2')
  await expect(ap).toHaveValue('0')
  for (const [n,count] of [[2,1],[1,0]]) {
    await gm.getByRole('link',{name:new RegExp('Stone Hound.*'+n+' Enemy')}).click()
    await gm.getByRole('link',{name:'Effects',exact:true}).click()
    await expect(gm.getByRole('group',{name:'Fatigue',exact:true})).toHaveCount(count)
    await gm.getByRole('link',{name:'← Shared Encounter',exact:true}).click()
  }
  await player.getByRole('link',{name:'← Shared Encounter',exact:true}).click()
  expect(await player.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await Promise.all([gm.screenshot({path:test.info().outputPath('gm.png')}),player.screenshot({path:test.info().outputPath('player.png')})])
  await button(gm,'End Shared Encounter').click()
  await gm.getByRole('dialog').getByRole('button',{name:'End Shared Encounter'}).click()
  await expect(player.getByRole('status')).toContainText('ended')
  await gm.close()
  await player.close()
})

test('only the GM advances and a retried turn advances exactly once', async ({request}) => {
  const api = process.env.MUTTS_SHARED_TEST_API
  test.skip(!api, 'Requires the combat service address.')
  const gm = {Authorization: 'Bearer ' + crypto.randomUUID()}
  const guest = {Authorization: 'Bearer ' + crypto.randomUUID()}
  const created = await request.post(api + '/rooms', {headers:gm})
  expect(created.ok()).toBe(true)
  const {id} = await created.json()
  const endpoint = api + '/rooms/' + id
  const write = (headers: typeof gm, revision: number, command: object) => request.post(endpoint, {headers, data:{revision, command}})
  const {emptySheet} = await import('@mutts/core/domain/sheet')
  try {
    const sheet = {id:crypto.randomUUID(),name:'Scout',sheet:emptySheet()}
    const added = await write(guest,1,{type:'add',sheet,initiative:12,quantity:1})
    expect(added.ok()).toBe(true)
    const view = await added.json()
    expect(view.gm).toBe(false)
    expect(view.owned).toEqual([view.actors[0].id])
    expect((await write(guest,2,{type:'advance'})).ok()).toBe(false)
    const attempted = await Promise.all([write(gm,2,{type:'advance'}),write(gm,2,{type:'advance'})])
    expect(attempted.map(r=>r.status()).sort()).toEqual([200,409])
    const current = await (await request.get(endpoint,{headers:gm})).json()
    expect(current.round).toBe(1)
    expect(current.turn).toBe(view.actors[0].id)
    expect((await write(guest,3,{type:'end'})).ok()).toBe(false)
  } finally {
    const current = await (await request.get(endpoint,{headers:gm})).json()
    await write(gm,current.revision,{type:'end'})
  }
})
