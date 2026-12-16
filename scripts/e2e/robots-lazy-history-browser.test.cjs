// Node 22: node --test scripts/e2e/robots-lazy-history-browser.test.cjs
const { before, test } = require('node:test')
const path = require('node:path')
const { chromium, webkit, expect } = require('@playwright/test')
const postcss = require('postcss')
const tailwind = require('tailwindcss')
const theme = require('../../tailwind.config.js')
const historyBundle = require('./robots-lazy-history-fixture/history-bundle.cjs')
const historyNetwork = require('./robots-lazy-history-fixture/history-network.cjs')
const { instanceId, receipt, answer, selected, history, detail } = require('./robots-lazy-history-fixture/history-data.cjs')

let js, css
before(async () => {
  const content = ['ui/skeleton.tsx', 'simple-messages-view/components/{ExecutionDetailEntries,ProcessGroupItem,ToolCallItem}.tsx']
    .map(file => path.resolve(__dirname, '../../app/components', file))
  const styles = postcss([tailwind({ ...theme, content })])
    .process(':root { --muted: 210 35% 85%; } @tailwind utilities;', { from: undefined })
  const [bundle, stylesheet] = await Promise.all([historyBundle(), styles])
  js = bundle
  css = stylesheet.css
})

const engines = { webkit, chromium }
for (const [name, engine] of Object.entries(engines)) {
  test(`${name}: one cold summary page; only the opened group loads details, with bounded retry and refresh`, { timeout: 45_000 }, async () => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage({ serviceWorkers: 'block' })
      const net = await historyNetwork(page, js, css)
      await net.goto()
      const chat = page.getByRole('region', { name: 'Chat history' })
      const button = name => chat.getByRole('button', { name })
      const latest = button(/^10 steps\b/), unrelated = button(/^86 steps\b/)
      const output = value => chat.getByText(`"${value}"`, { exact: true })
      await (await net.files()).ok([receipt])
      await expect(page.getByRole('list', { name: 'Cloud files' })).toHaveText(receipt.name)
      await expect(chat).toHaveCount(0)
      await net.settled()

      await page.getByRole('button', { name: 'Open chat' }).click()
      const cold = await net.history()
      await expect(chat.getByRole('status')).toHaveText('Loading history')
      await page.waitForFunction(id => window.robotsHistorySubscription?.filter === `instance_id=eq.${id}`, instanceId)
      await cold.ok(history())
      await expect(chat).toHaveAttribute('aria-busy', 'false')
      await expect(chat.getByText(answer, { exact: true })).toBeVisible()
      await expect(chat.getByText('Run the second search.', { exact: true })).toBeVisible()
      await expect(unrelated).toHaveAttribute('aria-expanded', 'false')
      await expect(latest).toHaveAttribute('aria-expanded', 'false')
      await net.settled()

      await latest.click()
      await expect(latest).toHaveAttribute('aria-expanded', 'true')
      const panel = page.locator(`[id="${await latest.getAttribute('aria-controls')}"]`)
      const firstBatch = selected.slice(0, 8), last = selected.at(-1)
      const first = await net.details(firstBatch)
      const status = panel.getByRole('status')
      await expect(status).toContainText('Loading execution details')
      await expect(status.locator('.animate-pulse').first()).toBeVisible()
      await expect(status.locator('.animate-pulse').first()).toHaveCSS('animation-name', 'pulse')
      await expect(panel.getByText(/Provider connector.*passed/)).toBeVisible()
      await expect(chat.getByText(answer, { exact: true })).toBeVisible()
      const loaded = firstBatch.map((row, i) => detail(row, `Search output ${i + 1}`))
      await first.ok(loaded.reverse()) // PostgREST need not return the input ID order.
      await expect(panel.getByText(/^"Search output/)).toHaveText(firstBatch.map((_, i) => `"Search output ${i + 1}"`))
      await expect(status).toHaveCount(0)
      await net.settled() // No automatic second batch, other group, or private-tool reads.

      await button('Load more execution details').click()
      await (await net.details([last])).unavailable()
      await expect(panel.getByRole('alert')).toContainText('Could not load execution details')
      await expect(output('Search output 1')).toBeVisible()
      await net.settled()
      await button('Retry loading details').click()
      await (await net.details([last])).ok([detail(last, 'Retried output')])
      await expect(output('Retried output')).toBeVisible()
      await expect(button('Retry loading details')).toHaveCount(0)
      await expect(button('Load more execution details')).toHaveCount(0)
      await expect(unrelated).toHaveAttribute('aria-expanded', 'false')
      await latest.click()
      await expect(output('Retried output')).toHaveCount(0)
      await net.settled()

      await button('Refresh history').click()
      const updated = 'Updated second run answer.'
      await (await net.history()).ok(history(updated))
      await expect(chat.getByText(updated, { exact: true })).toBeVisible()
      await expect(latest).toHaveAttribute('aria-expanded', 'false')
      await net.settled()
      await latest.click()
      const stale = await net.details(firstBatch)
      await expect(status).toBeVisible()
      await latest.click() // Close before the network responds, then open the same group again.
      await latest.click()
      const current = await net.details(firstBatch)
      await current.ok(firstBatch.map((row, i) => detail(row, `Updated output ${i + 1}`)))
      await expect(output('Updated output 1')).toBeVisible()
      await stale.ok(firstBatch.map(row => detail(row, 'Late output')))
      await net.settled()
      await expect(output('Updated output 1')).toBeVisible()
      await expect(output('Late output')).toHaveCount(0)
      await expect(output('Search output 1')).toHaveCount(0)
      await expect(output('Retried output')).toHaveCount(0)
      await expect(unrelated).toHaveAttribute('aria-expanded', 'false')
    } finally { await browser.close() }
  })
}