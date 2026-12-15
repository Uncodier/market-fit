import { contextService, type SelectedContextIds } from '@/app/services/context-service'
import { createClient } from '@/lib/supabase/client'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn(() => ({ from: jest.fn() })) }))

const from = jest.mocked(createClient).mock.results[0].value.from as jest.Mock
const select = jest.fn()
const eq = jest.fn()
const inIds = jest.fn()
const selection: SelectedContextIds = {
  contents: ['content-1'], leads: [], requirements: [], tasks: [], campaigns: [],
  quotations: [], deals: [], records: [],
}

beforeEach(() => {
  jest.clearAllMocks()
  from.mockReturnValue({ select })
  select.mockReturnValue({ eq })
  eq.mockReturnValue({ in: inIds })
})

it('loads the selected script from the text column for the active site', async () => {
  const row = { id: 'content-1', title: 'Product walkthrough', text: 'Show the first message arriving.' }
  inIds.mockResolvedValueOnce({ data: [row], error: null })

  await expect(contextService.getContextData(selection, 'site-1')).resolves.toMatchObject({ contents: [row] })
  expect(from).toHaveBeenCalledWith('content')
  const columns = select.mock.calls[0][0].split(',').map((column: string) => column.trim())
  expect(columns).toContain('text')
  expect(columns).not.toContain('content')
  expect(eq).toHaveBeenCalledWith('site_id', 'site-1')
  expect(inIds).toHaveBeenCalledWith('id', selection.contents)
})

it.each([
  { data: null, error: { code: '42703' } },
  { data: [], error: null },
])('rejects rather than silently dropping selected content when the read returns %j', async result => {
  const logError = jest.spyOn(console, 'error').mockImplementation(() => {})
  inIds.mockResolvedValueOnce(result)
  try {
    await expect(contextService.getContextData(selection, 'site-1')).rejects.toThrow('Failed to fetch context data')
  } finally {
    logError.mockRestore()
  }
})