import { fireEvent, render, screen, within } from '@testing-library/react'
import { CollectionGroupingBoard, GroupableBoard } from '@/app/components/ui/collection-grouping-board'
import { LocalizationProvider } from '@/app/context/LocalizationContext'

const rows = [null, 'West', 'East', 'West'].map((region, id) => ({ id: String(id), region }))
const fields = [{ value: 'region', label: 'Region', getValue: (row: typeof rows[number]) => row.region }]

it('reveals large groups incrementally without losing rows or navigating to hidden cards', () => {
  const group = { key: 'west', label: 'West', rows: Array.from({ length: 51 }, (_, i) => String(i)) }
  const open = jest.fn()
  render(<LocalizationProvider preferredLocale="en"><CollectionGroupingBoard groups={[group]} getKey={id => id}
    renderCard={(id, ordered) => <button onClick={() => open(ordered)}>{id}</button>} /></LocalizationProvider>)
  expect(screen.queryByRole('button', { name: '50' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '0' }))
  expect(open).toHaveBeenLastCalledWith(group.rows.slice(0, 50))
  fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
  fireEvent.click(screen.getByRole('button', { name: '50' }))
  expect(open).toHaveBeenLastCalledWith(group.rows)
})

it('keeps alternate columns separate from the editable native board and opens cards in displayed order', () => {
  const open = jest.fn()
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  const board = (items: typeof rows) => <LocalizationProvider preferredLocale="en">
    <GroupableBoard rows={items} fields={fields} defaultLabel="Stage" getKey={row => row.id}
      renderCard={(row, ordered) => <button onClick={() => open(row.id, ordered.map(r => r.id))}>Open {row.id}</button>}>
      <button>Native status action</button>
    </GroupableBoard>
  </LocalizationProvider>
  try {
    const { rerender } = render(board(rows))
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Group by' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name: 'Region' }))
    expect(screen.queryByText('Native status action')).not.toBeInTheDocument()
    expect(screen.getAllByRole('region').map(region => region.getAttribute('aria-label'))).toEqual(['East', 'West', 'Not set'])
    fireEvent.click(within(screen.getByRole('region', { name: 'West' })).getByRole('button', { name: 'Open 1' }))
    expect(open).toHaveBeenCalledWith('1', ['2', '1', '3', '0'])
    rerender(board(rows.slice(0, 1)))
    expect(screen.getByRole('button', { name: 'Native status action' })).toBeVisible()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  } finally { HTMLElement.prototype.scrollIntoView = original }
})