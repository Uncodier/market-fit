import { fireEvent, render, screen } from '@testing-library/react'
import type { Deal } from '@/app/deals/types'
import { DealsKanban } from '@/app/deals/components/DealsKanban'
import { dealGroupingFields, dealTablePage } from '@/app/deals/deal-grouping'
import { suggestGroupingFields } from '@/lib/collections/grouping'

jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
const currencies = ['USD', 'EUR', 'EUR', 'EUR', 'USD']
const deals = currencies.map((currency, i) => ({ id: `d${i}`, name: `Deal ${i}`, stage: 'proposal', currency, amount: 10, status: 'open' } as Deal))
const fields = dealGroupingFields(key => key)
const currency = fields.find(f => f.value === 'currency')!

it('suggests currency, not status, for an all-open mixed-currency collection', () => {
  expect(suggestGroupingFields(deals, fields)).toEqual([currency])
})

it('groups before paginating, including headers for a group continuing from the previous page', () => {
  const result = dealTablePage(deals, true, currency, 'Not set', 2, 2)
  expect(result.ordered.map(d => d.id)).toEqual(['d1', 'd2', 'd3', 'd0', 'd4'])
  expect(result.rows.map(d => d.id)).toEqual(['d3', 'd0'])
  expect([...result.headers]).toEqual([['d3', 'EUR'], ['d0', 'USD']])
})

it('opens deals in displayed order and provides no stage drag handles for alternate columns', () => {
  const onClick = jest.fn()
  const { container, rerender } = render(<DealsKanban deals={deals} field={currency} onDealClick={onClick} onUpdateDealStage={jest.fn()} />)
  expect(screen.getByRole('heading', { name: 'EUR' })).toBeVisible()
  expect(container.querySelector('[data-rfd-drag-handle-draggable-id]')).toBeNull()
  fireEvent.click(screen.getByText('Deal 1'))
  expect(onClick).toHaveBeenCalledWith(deals[1], [deals[1], deals[2], deals[3], deals[0], deals[4]])
  rerender(<DealsKanban deals={deals} onDealClick={onClick} onUpdateDealStage={jest.fn()} />)
  expect(screen.getByRole('heading', { name: 'Prospecting' })).toBeVisible()
  expect(container.querySelectorAll('[data-rfd-drag-handle-draggable-id]')).toHaveLength(5)
})