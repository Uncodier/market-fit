import '@testing-library/jest-dom'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { LocalizationProvider } from '@/app/context/LocalizationContext'
import { KanbanView as CatalogBoard } from '@/app/catalog/components/KanbanView'
import { OrdersKanban } from '@/app/orders/components/OrdersKanban'
import { KanbanView as SalesBoard } from '@/app/sales/components/KanbanView'
import { KanbanView as ShipmentBoard } from '@/app/shipments/components/KanbanView'
import type { DetailViewLink } from '@/app/components/navigation/DetailViewLink'
import type { OrderWithRelations } from '@/app/orders/types'
import type { ShipmentWithRelations } from '@/app/shipments/types'
import type { CatalogItem, Sale } from '@/app/types'
import { navigateToOrder } from '@/lib/navigation/navigation-helpers'
import { marketplaceItem } from '../../marketplace/catalog-fixture'

const mockOpenDetail = jest.fn()
jest.mock('@/app/components/navigation/DetailViewLink', () => ({
  DetailViewLink: ({ href, siteId, paths, children }: ComponentProps<typeof DetailViewLink>) =>
    <a href={href} onClick={event => { event.preventDefault(); mockOpenDetail(siteId, href, paths()) }}>{children}</a>,
}))
jest.mock('@/lib/navigation/navigation-helpers', () => ({ navigateToOrder: jest.fn() }))
jest.mock('@/app/context/PermissionContext', () => ({
  useOptionalPermissions: () => ({ capabilities: {}, can: () => true }),
}))
jest.mock('@/app/components/dashboard/campaign-revenue-donut', () => ({ formatCurrency: (amount: number) => `$${amount}` }))

const wrapper = ({ children }: React.PropsWithChildren) => <LocalizationProvider preferredLocale="en">{children}</LocalizationProvider>
const timestamp = '2026-01-02T12:00:00Z'
const scrollIntoView = HTMLElement.prototype.scrollIntoView
beforeAll(() => { HTMLElement.prototype.scrollIntoView = jest.fn() })
afterAll(() => { HTMLElement.prototype.scrollIntoView = scrollIntoView })

function groupBy(label: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Group by' }), { key: 'Enter' })
  fireEvent.click(screen.getByRole('option', { name: label }))
}

it('groups the current catalog page, keeping native column limits, variants, links and reordering on return', () => {
  const items: CatalogItem[] = Array.from({ length: 12 }, (_, i) => ({
    ...marketplaceItem(`item-${i}`), kind: i === 1 ? 'service' : 'product',
    ...(i === 11 ? { parent_id: 'item-0' } : {}),
  }))
  const onDragEnd = jest.fn()
  const { container } = render(<CatalogBoard siteId="site" items={items} categories={[]} isDragEnabled onDragEnd={onDragEnd} />, { wrapper })
  expect(screen.getByRole('heading', { name: 'Variants' })).toBeVisible()
  expect(screen.queryByText('item-10')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /load more/i }))
  expect(screen.getByText('item-10')).toBeVisible()

  groupBy('Item type')
  expect(container.querySelector('[data-rfd-droppable-id]')).toBeNull()
  const services = within(screen.getByRole('region', { name: 'Services' }))
  expect(services.getByText('item-1')).toBeVisible()
  fireEvent.click(services.getByRole('link'))
  const products = items.filter(item => item.kind === 'product' && !item.parent_id)
  expect(mockOpenDetail).toHaveBeenCalledWith('site', '/catalog/item-1', [...products, items[1], items[11]].map(item => `/catalog/${item.id}`))

  groupBy('Category')
  expect(screen.getByText('item-10')).toBeVisible()
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id="item-10"]')).toBeInTheDocument()
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id="item-11"]')).toBeNull()
  expect(onDragEnd).not.toHaveBeenCalled()
})

it('restores ranked catalog search results after grouping and drops old suggestions on a new page', () => {
  const items: CatalogItem[] = (['manual', 'inventory', 'manual'] as const).map((availability_mode, i) => ({
    ...marketplaceItem(`rank-${i}`), availability_mode,
  }))
  const board = (page: CatalogItem[]) => <CatalogBoard items={page} searchQuery="coffee" categories={[]} />
  const { rerender } = render(board(items), { wrapper })
  const rankedColumn = 'Search results · relevance'
  expect(screen.getByRole('combobox')).toHaveAttribute('aria-description', `Group by: ${rankedColumn}`)
  groupBy('Availability Mode')
  expect(screen.getByRole('region', { name: 'Inventory' })).toHaveTextContent('rank-1')
  groupBy(rankedColumn)
  expect(screen.getAllByRole('img').map(image => image.getAttribute('alt'))).toEqual(items.map(item => item.name))

  groupBy('Availability Mode')
  rerender(board([marketplaceItem('next-page')]))
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.getByRole('heading', { name: rankedColumn })).toBeVisible()
  expect(screen.getAllByRole('link')).toHaveLength(1)
  expect(screen.getByRole('link')).toHaveAttribute('href', '/catalog/next-page')
})

it('groups orders by displayed fulfillment, keeping provider controls and permitted actions on their original rows', () => {
  const orders: OrderWithRelations[] = ['first', 'provider', 'last'].map((id, i) => ({
    id, site_id: 'site', sale_id: `sale-${id}`, order_number: `Order ${id}`, items: [], subtotal: 10,
    tax_total: 0, discount_total: 0, total: 10, status: 'pending', created_at: timestamp, updated_at: timestamp,
    sale_order_items: [{ name: 'Coffee', quantity: 1, status: 'new' }], fulfillment_method: i === 1 ? 'ship' : 'pickup',
    metadata: i === 1 ? { marketplace: { provider: 'rappi' } } : null,
  }))
  const actions = { onOrderClick: jest.fn(), onUpdateOrderStatus: jest.fn(), onPay: jest.fn(), onPrintFull: jest.fn(),
    onPrintDelta: jest.fn(), onCancel: jest.fn(), onSplit: jest.fn() }
  const { container, rerender } = render(<OrdersKanban orders={orders} canCancel {...actions} />, { wrapper })
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id="first"]')).toBeInTheDocument()
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id="provider"]')).toBeNull()

  groupBy('Fulfillment')
  expect(container.querySelector('[data-rfd-droppable-id]')).toBeNull()
  const delivery = within(screen.getByRole('region', { name: 'Delivery' }))
  expect(delivery.getByRole('button', { name: 'Refresh provider status' })).toBeVisible()
  fireEvent.keyDown(delivery.getByRole('button', { name: 'Order actions' }), { key: 'Enter' })
  expect(screen.queryByRole('menuitem', { name: 'Cancel order' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open order' }))
  expect(actions.onOrderClick).toHaveBeenCalledWith(orders[1], [orders[1], orders[0], orders[2]])

  const pickup = within(screen.getByRole('region', { name: 'Pickup' }))
  fireEvent.keyDown(pickup.getAllByRole('button', { name: 'Order actions' })[1], { key: 'Enter' })
  fireEvent.click(screen.getByRole('menuitem', { name: 'Print changes' }))
  expect(actions.onPrintDelta).toHaveBeenCalledWith(orders[2])

  rerender(<OrdersKanban orders={[orders[0]]} canCancel={false} {...actions} />)
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.queryByText('Order provider')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Pending' })).toBeVisible()
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
  expect(actions.onUpdateOrderStatus).not.toHaveBeenCalled()
})

it('preserves sale actions and navigation in source order without interpreting sources as statuses', () => {
  const sales: Sale[] = (['retail', 'online', 'retail'] as const).map((source, i) => ({
    id: `sale-${i}`, title: `Sale ${i}`, productName: 'Coffee', amount: 12, amount_due: 12, status: 'pending',
    leadId: null, leadName: null, campaignId: null, segmentId: null, saleDate: timestamp, paymentMethod: 'cash',
    source, siteId: 'site', userId: 'user', createdAt: timestamp, updatedAt: timestamp,
  }))
  const actions = { onSaleClick: jest.fn(), onUpdateSaleStatus: jest.fn(), onPrintSale: jest.fn(), onRegisterPayment: jest.fn() }
  const { container } = render(<SalesBoard sales={sales} {...actions} />, { wrapper })
  groupBy('Source')
  const online = within(screen.getByRole('region', { name: 'online' }))
  expect(container.querySelector('[data-rfd-droppable-id]')).toBeNull()
  for (const label of ['Register payment', 'Print']) {
    fireEvent.keyDown(online.getByRole('button', { name: 'Sale actions' }), { key: 'Enter' })
    fireEvent.click(screen.getByRole('menuitem', { name: label }))
  }
  expect(actions.onRegisterPayment).toHaveBeenCalledWith(sales[1])
  expect(actions.onPrintSale).toHaveBeenCalledWith(sales[1])
  expect(actions.onSaleClick).not.toHaveBeenCalled()
  fireEvent.click(online.getByText('Sale 1'))
  expect(actions.onSaleClick).toHaveBeenCalledWith(sales[1], [sales[1], sales[0], sales[2]])
  groupBy('Status')
  expect(container.querySelector('[data-rfd-droppable-id="pending"]')).toHaveTextContent('Sale 1')
  expect(actions.onUpdateSaleStatus).not.toHaveBeenCalled()
})

it('gives manual sales a drag handle only when a field editor is present, never provider-owned sales', () => {
  const sales: Sale[] = (['retail', 'online', 'retail', 'marketplace', 'online'] as const).map((source, i) => ({
    id: `sale-${i}`, title: `Sale ${i}`, productName: 'Coffee', amount: 12, amount_due: 12, status: 'pending',
    leadId: null, leadName: null, campaignId: null, segmentId: null, saleDate: timestamp, paymentMethod: 'cash',
    source, siteId: 'site', userId: 'user', createdAt: timestamp, updatedAt: timestamp,
  }))
  const editor = jest.fn(), status = jest.fn()
  const { container } = render(<SalesBoard sales={sales} siteId="site" onGroupMove={editor} onUpdateSaleStatus={status}
    onSaleClick={jest.fn()} onPrintSale={jest.fn()} onRegisterPayment={jest.fn()} />, { wrapper })
  groupBy('Source')
  expect(container.querySelectorAll('[data-rfd-drag-handle-draggable-id]')).toHaveLength(4)
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id="sale-3"]')).toBeNull()
  expect(editor).not.toHaveBeenCalled()
  expect(status).not.toHaveBeenCalled()
})

it('keeps shipment and order destinations distinct, with missing carriers last and provider status protected', () => {
  const shipments: ShipmentWithRelations[] = [undefined, 'Local', 'Express', 'Local'].map((carrier, i) => ({
    id: `s${i}`, site_id: 'site', user_id: 'user', sale_order_id: `o${i}`, sale_orders: { order_number: `Order ${i}`, total: 10 },
    origin_location_id: 'location', status: 'pending', stock_decremented: false, created_at: timestamp, updated_at: timestamp,
    carrier, metadata: i === 2 ? { marketplace: { provider: 'uber_eats' } } : null,
  }))
  const onUpdateShipmentStatus = jest.fn()
  const { container } = render(<ShipmentBoard siteId="site" shipments={shipments} onUpdateShipmentStatus={onUpdateShipmentStatus} />, { wrapper })
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id="s1"]')).toBeInTheDocument()
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id="s2"]')).toBeNull()

  groupBy('Carrier')
  expect(container.querySelector('[data-rfd-droppable-id]')).toBeNull()
  expect(screen.getByRole('region', { name: 'Not set' })).toHaveTextContent('Order 0')
  const express = within(screen.getByRole('region', { name: 'Express' }))
  expect(express.getByText('Uber Eats')).toBeVisible()
  fireEvent.click(express.getByRole('link'))
  expect(mockOpenDetail).toHaveBeenCalledWith('site', '/shipments/s2', [2, 1, 3, 0].map(i => `/shipments/s${i}`))
  fireEvent.click(express.getByRole('button', { name: 'Order 2' }))
  expect(navigateToOrder).toHaveBeenCalledWith(expect.objectContaining({ orderId: 'o2', orderNumber: 'Order 2' }))
  expect(onUpdateShipmentStatus).not.toHaveBeenCalled()
})