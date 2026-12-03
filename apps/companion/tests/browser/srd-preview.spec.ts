import { expect, test } from '@playwright/test'
import { chapters } from '@mutts/data/rulebook'
import chapter from './damage-and-defeat.fixture.json' with { type: 'json' }

test('mobile SRD preview searches, follows an official entry, and returns to the passage offline', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/#/srd-preview')
  await expect(page.locator('.offline-status')).toHaveAttribute('data-state', 'ready')
  const expected = chapter.flatMap(section => [section.title, ...section.paragraphs.map(text => text.replaceAll('**', ''))])
  const article = page.locator('article.srd-prose')
  await expect(article).toBeVisible()
  const prose = await article.evaluate(element => {
    const copy = element.cloneNode(true) as HTMLElement
    for (const item of copy.querySelectorAll('li')) item.prepend('• ')
    for (const block of copy.querySelectorAll('h1,h2,h3,p,li')) {
      block.prepend(' ')
      block.append(' ')
    }
    return copy.textContent?.replace(/\s+/g, ' ').trim()
  })
  expect(prose).toBe(expected.join(' ').replace(/\s+/g, ' ').trim())
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Contents' }).click()
  const contents = page.getByRole('dialog').getByRole('navigation', { name: 'Rulebook Pages' })
  await expect(contents.getByRole('link')).toHaveText(chapters.filter(page => !page.parent).map(page => page.title))
  await expect(contents.getByRole('link', { name: 'Skill Tags', exact: true })).toHaveCount(0)
  await contents.getByRole('button', { name: 'Expand Skill Rules' }).click()
  await expect(contents.getByRole('link', { name: 'Skill Tags', exact: true })).toBeVisible()
  await contents.getByRole('link', { name: 'Skill Rules', exact: true }).click()
  await expect(page).toHaveURL(/srd\/skill-rules$/)
  await page.getByRole('button', { name: 'Search Rules' }).click()
  await page.getByRole('searchbox').fill('recovery skills')
  await page.getByRole('dialog').getByRole('link', { name: /^Using Recovery Skills/ }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()
  const tag = article.getByRole('link', { name: '[Regenerate]', exact: true }).first()
  await tag.scrollIntoViewIfNeeded()
  const readingPosition = await page.evaluate(() => window.scrollY)
  await tag.click()
  const def = page.locator('[id="reference-boon.regenerate"]')
  await expect(def).toHaveAttribute('open', '')
  await expect(def.locator('p').first()).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Using Recovery Skills - Outside of Combat' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeCloseTo(readingPosition, 0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.goto('/#/srd')
  await expect(page.getByRole('main', { name: 'Rulebook', exact: true }).getByRole('heading', { name: 'Modular Universal Tag-based Tabletop System' })).toBeVisible()
})
