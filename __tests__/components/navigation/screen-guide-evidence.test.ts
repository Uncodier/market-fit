/** @jest-environment node */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { screenFaqCatalog } from '@/app/components/screen-assistant/screen-faqs'

test('every screen guide has an identifiable implementation in this checkout', () => {
  const root = join(__dirname, 'faq-evidence')
  const keys: string[] = []
  for (const file of readdirSync(root).filter(name => name.endsWith('.json'))) {
    const evidence: Record<string, string[]> = JSON.parse(readFileSync(join(root, file), 'utf8'))
    for (const [key, sources] of Object.entries(evidence)) {
      keys.push(key)
      expect(sources.length).toBeGreaterThan(0)
      for (const source of sources) {
        expect(source).toMatch(/^app\/.+\.tsx?$/)
        expect({ key, source, exists: existsSync(join(process.cwd(), source)) }).toMatchObject({ exists: true })
      }
    }
  }
  expect(keys.sort()).toEqual(Object.keys(screenFaqCatalog).sort())
})