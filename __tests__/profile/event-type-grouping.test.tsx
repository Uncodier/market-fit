import { fireEvent, render, screen } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { EventTypesSection } from '@/app/profile/components/EventTypesSection'
import type { Site } from '@/app/context/SiteContext'

it('preserves the workspace of each editable event when grouping by meeting duration', () => {
  const types = [30, 60, 30].map((duration, i) => ({ id: String(i), slug: `event-${i}`, title: `Meeting ${i}`, duration,
    enabled: true, buffer: 0, site_id: i === 2 ? 'b' : 'a' }))
  const sites = [{ id: 'a', name: 'North' }, { id: 'b', name: 'South' }] as Site[]
  const save = jest.fn()
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  try {
    render(<LocalizationProvider preferredLocale="en"><EventTypesSection sites={sites} eventTypes={types}
      isUpdating={false} onSaveEventTypes={save} /></LocalizationProvider>)
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Group by' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name: /Duration/ }))
    expect(screen.getAllByText(/^Meeting \d/).map(node => node.textContent)).toEqual(['Meeting 0', 'Meeting 2', 'Meeting 1'])
    expect(save).not.toHaveBeenCalled()
    expect(screen.getAllByText('North')).toHaveLength(2)
    fireEvent.click(screen.getByText('Meeting 2'))
    expect(screen.getByRole('combobox', { name: /Site/ })).toHaveTextContent('South')
  } finally { HTMLElement.prototype.scrollIntoView = original }
})