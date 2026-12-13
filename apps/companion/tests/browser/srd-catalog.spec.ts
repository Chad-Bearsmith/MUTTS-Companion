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
