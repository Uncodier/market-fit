import type { DragDropContextProps, DraggableProps, DroppableProps } from '@hello-pangea/dnd'
import { act, render, screen } from '@testing-library/react'
import { DealsKanban } from '@/app/deals/components/DealsKanban'
import { dealCompanyMove } from '@/app/deals/deal-company-move'
import { dealGroupingFields } from '@/app/deals/deal-grouping'
import type { Deal } from '@/app/deals/types'
import { updateDeal } from '@/app/deals/actions'
import { toast } from 'sonner'

jest.mock('@/app/deals/actions', () => ({ updateDeal: jest.fn() }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key }) }))
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }))
let mockDnd: DragDropContextProps
jest.mock('@hello-pangea/dnd', () => {
  const provided = { innerRef: () => {}, draggableProps: {}, droppableProps: {}, dragHandleProps: {} }
  return {
    DragDropContext: (props: DragDropContextProps) => { mockDnd = props; return props.children },
    Draggable: ({ draggableId, isDragDisabled, children }: DraggableProps) => <div data-testid={draggableId} data-disabled={isDragDisabled}>{children(provided as never, {} as never, {} as never)}</div>,
    Droppable: ({ droppableId, isDropDisabled, children }: DroppableProps) => <section aria-label={droppableId} data-disabled={isDropDisabled}>{children(provided as never, {} as never)}</section>,
  }
})

const a = '00000000-0000-4000-8000-000000000001', b = '00000000-0000-4000-8000-000000000002'
const live = '00000000-0000-4000-8000-000000000003'
const deals = [{ company_id: a, companies: { name: 'Alpha' } }, { company_id: b, companies: { name: 'Beta' } }].map((row, i) => ({
  ...row, id: `deal-${i}`, name: `Deal ${i}`, stage: 'proposal', status: 'open', currency: 'EUR', amount: 72,
  site_id: live, updated_at: '2026-02-04T03:00:00Z', sales_order_id: null, accepted_quotation_id: null,
} as Deal))
const refresh = jest.fn(async () => {}), stage = jest.fn()
function board(rows = deals, grouping = 'company') {
  const fields = dealGroupingFields(key => key, dealCompanyMove(live, refresh))
  return <DealsKanban deals={rows} field={fields.find(f => f.value === grouping)} onDealClick={jest.fn()} onUpdateDealStage={stage} />
}
async function drop(from: string, to: string, id = deals[0].id) {
  const result = { source: { droppableId: from, index: 0 }, draggableId: id, destination: { droppableId: to, index: 1 }, reason: 'DROP' }
  await act(async () => {
    mockDnd.onBeforeDragStart?.(result as never)
    await mockDnd.onDragEnd(result as never, {} as never)
  })
}
beforeEach(() => jest.clearAllMocks())

it('saves only the resolved company ID and refreshes only on success; failure leaves the card in place', async () => {
  jest.mocked(updateDeal).mockResolvedValueOnce({ error: 'Denied', deal: null }).mockResolvedValueOnce({ error: null, deal: { ...deals[0], company_id: b } })
  render(board())
  await drop('value:Alpha', 'value:Alpha')
  await drop('value:Alpha', 'value:Missing')
  expect(updateDeal).not.toHaveBeenCalled()
  await drop('value:Alpha', 'value:Beta')
  expect(refresh).not.toHaveBeenCalled()
  expect(screen.getByRole('region', { name: 'value:Alpha' })).toHaveTextContent('Deal 0')
  expect(toast.error).toHaveBeenCalled()
  await drop('value:Alpha', 'value:Beta')
  expect(updateDeal).toHaveBeenLastCalledWith({ id: deals[0].id, site_id: live, company_id: b }, deals[0].updated_at)
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(stage).not.toHaveBeenCalled()
})

it('blocks closed, linked and foreign deals, caption collisions, and display-only groups; preserves native stage moves', async () => {
  const { rerender } = render(board())
  for (const changes of [{ status: 'won' }, { stage: 'closed_lost' }, { sales_order_id: 'sale' }, { accepted_quotation_id: 'quote' }, { site_id: 'foreign' }]) {
    rerender(board([{ ...deals[0], ...changes } as Deal, deals[1]]))
    expect(screen.getByTestId(deals[0].id)).toHaveAttribute('data-disabled', 'true')
    await drop('value:Alpha', 'value:Beta')
  }
  rerender(board([...deals, { ...deals[1], id: 'other', company_id: a }]))
  expect(screen.getByRole('region', { name: 'value:Beta' })).toHaveAttribute('data-disabled', 'true')
  await drop('value:Alpha', 'value:Beta')
  for (const field of ['status', 'currency', 'industry']) {
    rerender(board(deals, field))
    expect(screen.getByTestId(deals[0].id)).toHaveAttribute('data-disabled', 'true')
    await drop('value:Alpha', 'closed_won')
  }
  expect(updateDeal).not.toHaveBeenCalled()
  expect(stage).not.toHaveBeenCalled()
  rerender(board(deals, 'native'))
  await drop('proposal', 'proposal')
  await drop('proposal', 'value:Beta')
  await drop('proposal', 'qualification')
  expect(stage.mock.calls).toEqual([[deals[0].id, 'qualification']])
})

it('checks demo mode again when saving a previously live card', async () => {
  const move = dealCompanyMove(live, refresh)
  localStorage.setItem('currentSiteId', 'demo-habituall')
  try {
    expect(move.canMove?.(deals[0])).toBe(false)
    await move.save(deals[0], b)
    expect(updateDeal).not.toHaveBeenCalled()
  } finally { localStorage.removeItem('currentSiteId') }
})