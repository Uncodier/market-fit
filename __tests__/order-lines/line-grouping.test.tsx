import { fireEvent, render, screen, within } from '@testing-library/react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { OrderLinesTable } from '@/app/order-lines/components/OrderLinesTable'
import type { OrderLineRow } from '@/app/order-lines/types'

function line(id: string, orderId: string, customer: string): OrderLineRow {
  return { id, saleOrderItemId: id, unitIndex: 0, unitCount: 1, saleOrderId: orderId, catalogItemId: null, name: id,
    description: null, quantity: 1, unitPrice: 15, subtotal: 15, status: 'pending', createdAt: '2026-01-02', sentAt: null,
    inProgressAt: null, readyAt: null, completedAt: null, deliveredAt: null, assigneeId: null, shipmentId: null,
    shipment: null, metadata: null, modifiers: [], order: { id: orderId, orderNumber: orderId, status: 'pending',
      fulfillmentMethod: null, scheduledFor: null, originLocationId: null, createdAt: '2026-01-02', updatedAt: '2026-01-02',
      source: null, customer: { id: customer, name: customer } } }
}

it('groups the current page but never combines different orders into a bulk mutation', () => {
  const rows = [line('L1', '100', 'West'), line('L2', '200', 'East'), line('L3', '300', 'West'), line('L4', '100', 'West')]
  const advance = jest.fn()
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = jest.fn()
  try {
    render(<LocalizationProvider preferredLocale="en"><OrderLinesTable lines={rows} page={1} pageSize={50} totalCount={500}
      locationNames={{}} canUpdate assignees={[]} onPageChange={jest.fn()} onOrderClick={jest.fn()}
      onAdvanceOrder={advance} onAssigneeChange={jest.fn()} onStatusChange={jest.fn()} /></LocalizationProvider>)
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Group by' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('option', { name: 'Customer' }))
    expect(screen.getByText('West · 2')).toBeVisible()
    expect(advance).not.toHaveBeenCalled()
    const row = screen.getByRole('button', { name: '#100' }).closest('tr')!
    fireEvent.click(within(row).getByRole('button', { name: /Mark all/ }))
    expect(advance).toHaveBeenCalledWith([rows[0], rows[3]])
  } finally { HTMLElement.prototype.scrollIntoView = original }
})