import { publishedConditions } from '@mutts/data'
import { expect, test } from '@playwright/test'

test('SRD headings select the chapter category, ambiguous Tags resolve in context, and the reader link survives catalog navigation', async ({ page }) => {
  const article = page.locator('article.srd-prose')
  for (const [chapter, context, count] of [['skill-tags', 'Skill', 12], ['flaw-tags', 'Flaw', 2], ['wealth-rewards', 'Reward', 3]] as const) {
    await page.goto('/#/srd/' + chapter)
    const categories = article.locator('h2 .srd-catalog-heading')
    await expect(categories).toHaveCount(count)
    for (const link of await categories.all()) {
      const params = new URLSearchParams((await link.getAttribute('href'))!.split('?')[1])
      expect(params.get('context')).toBe(context)
      expect(params.get('category') + ' Tags').toBe(await link.textContent())
    }
  }
  await page.goto('/#/srd/flaw-tags/bane-tags')
  await article.getByRole('link', { name: 'Bane Tags', exact: true }).click()
  const filters = page.getByText('Filters · Bane, Flaw', { exact: true })
  await filters.click()
  await expect(page.getByRole('combobox', { name: 'Category', exact: true })).toHaveValue('Bane')
  await expect(page.getByRole('combobox', { name: 'Context', exact: true })).toHaveValue('Flaw')
  await page.getByRole('navigation', { name: 'Reference' }).getByRole('link', { name: 'Banes & Boons' }).click()
  await page.getByRole('link', { name: 'Rulebook', exact: true }).click()
  await expect(page).toHaveURL(/#\/srd\/flaw-tags\/bane-tags$/)

  await page.goto('/#/srd/example-flaws')
  await expect(article.getByRole('link', { name: '[Permanent]', exact: true }).first()).toHaveAttribute('href', /entry=flaw\.permanent&/)
  await page.goto('/#/srd/wealth-rewards')
  await expect(article.locator('#srd-independent-tags').getByRole('link', { name: '[No Improvement]' })).toHaveAttribute('href', /entry=reward-independent\.no-improvement&/)
  await expect(article.locator('#srd-restriction-tags').getByRole('link', { name: '[No Improvement]' })).toHaveAttribute('href', /entry=reward-restriction\.no-improvement&/)
  await page.goto('/#/srd/banes-boons')
  await article.locator('h1').getByRole('link').click()
  await expect(page.getByRole('status').filter({ hasText: publishedConditions.conditions.length + ' conditions found' })).toBeVisible()
})

test('Rulebook examples, heading Tags and Reference links preserve the passage',async({page})=>{
  const article=page.locator('article.srd-prose')
  for(const [chapter,expected] of [
    ['skill-rules',{'Passive':'function.passive','Explosive 1':'unique.explosive-n'}],
    ['skill-advancement',{'Universal':'function.universal'}],
    ['skill-tags',{'Use 5 Boost':'restriction.use-n-x','On Use N Boost':'trigger.on-x'}],
    ['example-flaws',{'Amplify Fire':'bane.amplify-x'}],
    ['example-skills',{'1 Free':'unique.n-free','Autonomous 1':'independent.autonomous-n','Exhausting 2 Summon':'independent.x-summon',
      'Exhausting 2':'restriction.exhausting-n','7 Charges':'restriction.charges','Wildshape Boon':'boon.z-boon',
      'Remove Hidden':'effect.remove-specific','If Wildshape':'restriction.if-x','On Fire':'trigger.on-x','On Piercing':'trigger.on-x',
      'Reduce Fire':'boon.reduce-x','Boost Health':'boon.boost-x-universal-or-category','Boost Stamina':'boon.boost-x-universal-or-category'}],
    ['wealth-rewards',{'1 Use':'reward.uses','5 Uses':'reward.uses','Attached To Enchanted Sword':'reward-unique.attached-to-x','Cumulative Boost Attack':'boon.cumulative-x'}],
    ['environmental-effects',{'Fatigue':'condition.bane.fatigue','Amplify Void':'bane.amplify-x','Recurring Fire':'bane.recurring-x','Boost Attack':'boon.boost-x-universal-or-category'}],
  ] as const){
    await page.goto('/#/srd/'+chapter)
    for(const [text,id] of Object.entries(expected)){
      const section=['Universal','Passive'].includes(text)?article.getByRole('heading'):article
      const link=section.getByRole('link',{name:'['+text+']',exact:true})
      await expect(link).toHaveCount(text==='Autonomous 1'?3:['Wildshape Boon','Remove Hidden'].includes(text)?2:1)
      await expect(link.first()).toHaveAttribute('href',new RegExp('entry='+id+'&reader='+chapter))
    }
  }
  await expect(article.getByRole('link',{name:'[Interactable]'})).toHaveAttribute('href','#/srd/environmental-effects/environmental-tags')
  await article.getByRole('link',{name:'[Fatigue]'}).click()
  await expect(page.locator('#reference-condition\\.bane\\.fatigue')).toHaveAttribute('open','')
  await page.goto('/#/srd/example-skills/independent-skills')
  await article.getByRole('link',{name:'[Autonomous 1]'}).first().click()
  await page.locator('[id="reference-independent.autonomous-n"]').getByRole('link',{name:'[Independent]',exact:true}).first().click()
  await expect(page).toHaveURL(/entry=function\.independent&reader=example-skills%2Findependent-skills/)
  await page.getByRole('link',{name:'Rulebook',exact:true}).click()
  await expect(page).toHaveURL(/#\/srd\/example-skills\/independent-skills$/)
})
