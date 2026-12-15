import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { FormProvider, useForm } from 'react-hook-form'
import { LocalizationProvider, useLocalization } from '@/app/context/LocalizationContext'
import { useSite } from '@/app/context/SiteContext'
import type { RoundRobinCalendar } from '@/app/context/site-types'
import { SocialSection } from '@/app/components/settings/SocialSection'
import { CalendarSection } from '@/app/components/settings/CalendarSection'
import type { SiteFormValues } from '@/app/components/settings/form-schema'
import { SettingsContentLayout } from '@/app/settings/settings-content-layout'
import { useSettingsQuickNav } from '@/app/settings/use-settings-quick-nav'

const mockCalendars: RoundRobinCalendar[] = []
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({
  currentSite: { id: 'site-one', billing: { addons_count: 3 }, settings: { calendars: mockCalendars } },
}) }))
jest.mock('@/app/context/BillingLimitContext', () => ({ useBillingLimit: () => ({}) }))
jest.mock('@/app/services/site-members-service', () => ({ siteMembersService: { getMembers: async () => [] } }))

function Content({ segment }: { segment: 'calendar' | 'social' }) {
  const { t } = useLocalization()
  const { currentSite } = useSite()
  const sections = useSettingsQuickNav(t, currentSite?.settings?.calendars)(segment)
  const form = useForm<SiteFormValues>({ defaultValues: { social_media: [
    { platform: 'instagram', username: 'studio' }, { platform: 'instagram', handle: '@personal' },
  ] } })
  return <SettingsContentLayout sections={sections}>
    {segment === 'social' ? <FormProvider {...form}>
      <SocialSection active />
      <button onClick={() => form.setValue('social_media.0.username', 'renamed')}>Rename account</button>
      <button onClick={() => form.setValue('social_media', [])}>Clear accounts</button>
    </FormProvider> : <CalendarSection />}
  </SettingsContentLayout>
}

const content = (segment: 'calendar' | 'social') => <LocalizationProvider preferredLocale="es"><Content segment={segment} /></LocalizationProvider>
const index = () => within(screen.getByRole('complementary', { name: 'En esta página' }))

it('indexes both accounts on direct entry, tracks nested edits and clears the last link', () => {
  render(content('social'))
  const first = index().getByRole('button', { name: 'Instagram · studio' })
  expect(index().getByRole('button', { name: 'Instagram · @personal' })).toBeInTheDocument()
  const target = document.getElementById('social-network-0')!
  target.scrollIntoView = jest.fn()
  fireEvent.click(first)
  expect(target.scrollIntoView).toHaveBeenCalled()
  fireEvent.click(screen.getByText('Rename account'))
  expect(index().getByRole('button', { name: 'Instagram · renamed' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Añadir red social' }))
  expect(index().getByRole('button', { name: 'Nueva red' })).toBeInTheDocument()
  const shiftedTarget = document.getElementById('social-network-1')!
  shiftedTarget.scrollIntoView = jest.fn()
  fireEvent.click(index().getByRole('button', { name: 'Instagram · renamed' }))
  expect(shiftedTarget.scrollIntoView).toHaveBeenCalled()
  fireEvent.click(screen.getByText('Clear accounts'))
  expect(index().getAllByRole('button')).toHaveLength(1)
})

it('keeps calendar links aligned with saved cards when the site settings change', async () => {
  mockCalendars.push({ id: 'demo', name: 'Demo AM', slug: 'demo-am', member_ids: [], duration: 30, buffer: 0, created_at: '' })
  const view = render(content('calendar'))
  await act(async () => {}) // Settle the calendar member lookup.
  const target = document.getElementById('calendar-demo')!
  target.scrollIntoView = jest.fn()
  fireEvent.click(index().getByRole('button', { name: 'Demo AM' }))
  expect(target.scrollIntoView).toHaveBeenCalled()
  mockCalendars[0] = { ...mockCalendars[0], name: 'Equipo norte' }
  view.rerender(content('calendar'))
  expect(index().getByRole('button', { name: 'Equipo norte' })).toBeInTheDocument()
  expect(index().queryByRole('button', { name: 'Demo AM' })).not.toBeInTheDocument()
  mockCalendars.splice(0)
  view.rerender(content('calendar'))
  expect(index().getAllByRole('button')).toHaveLength(1)
  expect(document.getElementById('calendar-demo')).toBeNull()
})