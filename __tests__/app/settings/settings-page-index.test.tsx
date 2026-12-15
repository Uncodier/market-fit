import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'
import { rawLocaleMessages } from '@/app/context/locale-catalog'
import { getActivitiesSections, getChannelsSections, getGeneralSections, getMarketplaceSections } from '@/app/settings/settings-navigation'

jest.mock('@/app/context/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key: string) => key === 'onThisPage' ? 'On this page' : key }),
}))

const sections = [{ id: 'store', title: 'Store', children: [{ id: 'store-kiosks', title: 'Location kiosks' }] }]
const translate = (key: string) => key

it('indexes the full marketplace and activities content, and adds owner-only cards only for owners', () => {
  expect(getMarketplaceSections(translate).map(item => item.id)).toEqual([
    'shop-share', 'shop-kiosk-share', 'shop-hero', 'shop-trust', 'shop-payouts', 'shop-payments', 'shop-self-service',
  ])
  expect(getActivitiesSections(translate)[0].children).toEqual(expect.arrayContaining([
    { id: 'activity-invoices_due', title: 'settings.nav.activity.invoicesDue' },
  ]))
  expect(getGeneralSections(translate).map(item => item.id)).toEqual(['site-information', 'web-resources'])
  expect(getGeneralSections(translate, true).map(item => item.id)).toEqual([
    'site-information', 'web-resources', 'site-ownership', 'site-danger-zone',
  ])
})

it.each(['en', 'es', 'fr', 'de', 'ja'] as const)('uses native %s labels for static index entries', locale => {
  const entries = [
    ...getGeneralSections(translate, true), ...getMarketplaceSections(translate),
    ...getChannelsSections(translate), ...getActivitiesSections(translate)[0].children!,
  ]
  const byId = new Map(entries.map(({ id, title }) => [id, title]))
  for (const id of ['site-ownership', 'site-danger-zone', 'shop-share', 'shop-kiosk-share', 'shop-payouts',
    'shop-payments', 'shop-self-service', 'support-channels', 'activity-conversation_automation_snooze', 'activity-invoices_due']) {
    const key = byId.get(id)!
    expect(rawLocaleMessages[locale][key]).toMatch(/\S/)
    if (locale !== 'en') expect(rawLocaleMessages[locale][key]).not.toBe(rawLocaleMessages.en[key])
  }
})

it('keeps the desktop index outside the form and jumps to its selected card', () => {
  render(<SettingsContentLayout sections={sections}><form><section id="store"><div id="store-kiosks" data-testid="kiosks" /></section></form></SettingsContentLayout>)
  const sidebar = screen.getByRole('complementary', { name: 'On this page' })
  const button = within(sidebar).getByRole('button', { name: 'Location kiosks' })
  const target = screen.getByTestId('kiosks')
  target.scrollIntoView = jest.fn()
  expect(button.closest('form')).toBeNull()
  fireEvent.click(button)
  expect(target.scrollIntoView).toHaveBeenCalledWith({ behavior: 'instant', block: 'start' })
  expect(button).toHaveAttribute('aria-current', 'location')
})

it('opens the compact index in a right drawer and moves focus to the selected card after closing', async () => {
  render(<SettingsContentLayout sections={sections}><section id="store"><div id="store-kiosks" data-testid="kiosks" /></section></SettingsContentLayout>)
  const trigger = screen.getByRole('button', { name: 'On this page' })
  const target = screen.getByTestId('kiosks')
  target.scrollIntoView = jest.fn()
  fireEvent.click(trigger)
  const dialog = screen.getByRole('dialog', { name: 'On this page' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Location kiosks' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(target).toHaveFocus())
  expect(target.scrollIntoView).toHaveBeenCalledWith({ block: 'start' })
})