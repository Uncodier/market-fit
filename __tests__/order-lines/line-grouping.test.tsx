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

it('localizes line states, actions, fulfillment, dates and counts in Spanish', () => {
  const row = line('Café', '100', 'Ana')
  row.status = 'in_progress'
  row.order.fulfillmentMethod = 'ship'
  row.order.scheduledFor = '2027-01-20T12:00:00Z'
  const change = jest.fn()
  render(<LocalizationProvider preferredLocale="es"><OrderLinesTable lines={[row]} page={1} pageSize={50} totalCount={1}
    locationNames={{}} canUpdate assignees={[]} onPageChange={jest.fn()} onOrderClick={jest.fn()}
    onAdvanceOrder={jest.fn()} onAssigneeChange={jest.fn()} onStatusChange={change} /></LocalizationProvider>)
  expect(screen.getByText('En progreso')).toBeVisible()
  expect(screen.getByText('Envío')).toBeVisible()
  expect(screen.getByText(/Programado .*ene/)).toBeVisible()
  expect(screen.getByText('Completar todas')).toBeVisible()
  expect(screen.getByText(/de/, { selector: 'p.text-xs' })).toHaveTextContent('1 – 1 de 1 artículo')
  fireEvent.click(screen.getByRole('button', { name: 'Marcar Café del pedido n.º 100 como completada' }))
  expect(change).toHaveBeenCalledWith(row, 'completed')
})

it('does not return an already completed unit when completing the rest of an order', () => {
  const ready = { ...line('A', '100', 'Ana'), status: 'completed' }
  const open = { ...line('B', '100', 'Ana'), status: 'preparing' }
  const advance = jest.fn()
  render(<LocalizationProvider preferredLocale="es"><OrderLinesTable lines={[ready, open]} page={1} pageSize={50} totalCount={2}
    locationNames={{}} canUpdate assignees={[]} onPageChange={jest.fn()} onOrderClick={jest.fn()}
    onAdvanceOrder={advance} onAssigneeChange={jest.fn()} onStatusChange={jest.fn()} /></LocalizationProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Completar todas' }))
  expect(advance).toHaveBeenCalledWith([open])
})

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