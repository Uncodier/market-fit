import { act, render, screen } from '@testing-library/react'
import { ContextMentionPicker } from '@/app/components/context/context-mention-picker'
import { MemberMentionOptions } from '@/app/components/simple-messages-view/components/MemberMentionOptions'

const mockSearch = jest.fn(), mockList = jest.fn()
jest.mock('@/app/hooks/use-user-data', () => ({ useUserData: () => ({ userData: {} }) }))
jest.mock('@/app/hooks/use-context-entities-search', () => ({ useContextEntitiesSearch: () => ({
  searchResults: {}, enabledCollections: [], loading: false, error: null, searchAll: mockSearch,
}) }))
jest.mock('@/lib/robots/instance-members', () => ({ listInstanceMembers: () => mockList() }))

it('shows independent placeholders during debounce and member lookup, then replaces each with its own result', async () => {
  jest.useFakeTimers()
  try {
    let finishSearch!: () => void
    mockSearch.mockReturnValue(new Promise<void>(resolve => { finishSearch = resolve }))
    mockList.mockResolvedValue([])
    render(<ContextMentionPicker query="alex" onClose={jest.fn()} onSelect={jest.fn()}>
      <MemberMentionOptions instanceId="instance" query="alex" onSelect={jest.fn()} />
    </ContextMentionPicker>)
    expect(screen.getByRole('status', { name: 'Loading members' })).toBeVisible()
    expect(screen.getByRole('status', { name: 'Searching context' })).toBeVisible()
    expect(screen.queryByText('No matching context items.')).toBeNull()
    await act(async () => { jest.advanceTimersByTime(300) })
    expect(screen.getByText('No matching members.')).toBeVisible()
    expect(screen.getByRole('status', { name: 'Searching context' })).toBeVisible()
    await act(async () => { finishSearch() })
    expect(screen.getByText('No matching context items.')).toBeVisible()
    expect(screen.queryByRole('status', { name: 'Searching context' })).toBeNull()
  } finally { jest.useRealTimers() }
})