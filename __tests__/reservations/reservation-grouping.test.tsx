import { act, fireEvent, render, screen } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { ReservationsList } from '@/app/reservations/components/ReservationsList'
import type { CalendarBlock, Reservation } from '@/app/types'

jest.mock('@/app/reservations/actions', () => ({ updateReservationStatus: jest.fn() }))
jest.mock('@/app/reservations/calendar-blocks-actions', () => ({ deleteCalendarBlock: jest.fn() }))
jest.mock('@/app/reservations/attestation-actions', () => ({ getReservationAttestationSignedUrl: jest.fn() }))
jest.mock('@/app/visits/actions', () => ({ getVisitsSettings: jest.fn(async () => ({ data: null })) }))

it.each(['service', 'date'] as const)('keeps unavailable time separate and preserves editable reservations in the %s list', async nativeGroup => {
  const time = { start_time: '2026-12-01T10:00:00Z', end_time: '2026-12-01T11:00:00Z', created_at: '', updated_at: '' }
  const rows: Reservation[] = (['pending', 'confirmed', 'pending'] as const).map((status, i) => ({ ...time,
    id: String(i), site_id: 'one', lead_id: `lead${i}`, lead: { name: `Guest ${i}` }, status, catalog_item: { name: 'Workshop' } }))
  const block: CalendarBlock = { ...time, id: 'block', site_id: 'one', entity_type: 'global', reason: 'Maintenance' }
  const edit = jest.fn()
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  try {
    await act(async () => { render(<LocalizationProvider preferredLocale="en"><ReservationsList pageScope="one" nativeGroup={nativeGroup} reservations={rows} blocks={[block]}
      sortBy="oldest" siteId="one" onUpdate={jest.fn()} onEdit={edit} /></LocalizationProvider>) })
    const select = screen.getByRole('combobox', { name: 'Group by' })
    expect(select).toHaveAttribute('aria-description', `Group by: ${nativeGroup === 'service' ? 'Service' : 'Date'}`)
    fireEvent.keyDown(select, { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name: 'Status' }))
    expect(screen.getByRole('row', { name: 'Pending 2' })).toBeVisible()
    expect(screen.getByText('Maintenance')).toBeVisible()
    fireEvent.click(screen.getByText('Guest 2'))
    expect(edit).toHaveBeenCalledWith(rows[2])
  } finally { HTMLElement.prototype.scrollIntoView = original }
})