/** @jest-environment node */
import { LAUNCHER_APPS } from '@/app/config/launcher-groups'
import { getParentScreenKey } from '@/app/config/navigation-areas'
import { platformManifest } from '../../scripts/docs/platform-manifest.cjs'

test('exports public discovery metadata for every launcher destination, including inherited screen blocks', () => {
  const { version, apps } = platformManifest()
  expect(version).toBe(1)
  expect(apps.map(({ key }: { key: string }) => key)).toEqual(LAUNCHER_APPS.map(({ item }) => item.key))
  for (const app of apps) {
    expect(Object.keys(app)).toEqual(['area', 'key', 'screens', 'title', 'groups', 'aliases', 'faq'])
    expect(app.screens).toContain(app.key)
    const parent = getParentScreenKey(app.key)
    if (parent) expect(app.screens).toContain(parent)
  }
  expect(apps).toContainEqual(expect.objectContaining({ key: 'reservations',
    aliases: expect.arrayContaining(['Reservas']), faq: expect.arrayContaining([
      expect.objectContaining({ question: expect.any(String), answer: expect.any(String) }),
    ]) }))
})