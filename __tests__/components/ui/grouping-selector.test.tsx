import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { GroupingSelector } from '@/app/components/ui/grouping-selector'
import { useCollectionGrouping } from '@/app/hooks/use-collection-grouping'
import { LocalizationProvider } from '@/app/context/LocalizationContext'

const candidates = [{ value: 'region', label: 'Region', getValue: (value: string) => value }]
const defaults = [{ value: 'stage', label: 'Stage' }]
function Example({ rows }: { rows: string[] }) {
  const { value, onChange, suggestions } = useCollectionGrouping(rows, candidates, 'stage')
  return <LocalizationProvider preferredLocale="en"><GroupingSelector {...{ value, onChange, suggestions, defaults }} /></LocalizationProvider>
}

it('lists suggestions inline with no heading or divider and falls back when the collection changes', async () => {
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  try {
    const { rerender } = render(<Example rows={['North', 'South', 'North']} />)
    const select = screen.getByRole('combobox', { name: 'Group by' })
    expect(select.querySelectorAll('svg circle[cx="12"][cy="12"]')).toHaveLength(2)
    fireEvent.keyDown(select, { key: 'Enter' })
    const menu = within(screen.getByRole('listbox'))
    expect(menu.getAllByRole('option').map(option => option.textContent)).toEqual(['Stage', 'Region'])
    expect(menu.queryByText('Suggested for this collection')).not.toBeInTheDocument()
    expect(menu.queryByRole('group')).not.toBeInTheDocument()
    expect(menu.queryByRole('separator', { hidden: true })).not.toBeInTheDocument()
    fireEvent.click(menu.getByRole('option', { name: 'Region' }))
    expect(select).toHaveAttribute('aria-description', 'Group by: Region')
    rerender(<Example rows={['North']} />)
    expect(select).toHaveAttribute('aria-description', 'Group by: Stage')
    fireEvent.keyDown(select, { key: 'Enter' })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    // Radix publishes aria-selected after keyboard focus reaches the checked item.
    await waitFor(() => expect(screen.getByRole('option', { name: 'Stage' })).toHaveAttribute('aria-selected', 'true'))
  } finally { HTMLElement.prototype.scrollIntoView = original }
})