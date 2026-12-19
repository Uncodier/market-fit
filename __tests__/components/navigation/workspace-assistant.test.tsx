import { usePathname, useSearchParams } from 'next/navigation'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { WorkspaceWithAssistant } from '@/app/components/screen-assistant/WorkspaceWithAssistant'
import { HelpButton } from '@/app/components/ui/help-button'
import { getWorkspaceToolActions } from '@/app/components/screen-assistant/workspace-tool-actions'
import { operationsFaqs } from '@/app/components/screen-assistant/faq-operations'

const liveSite = '10000000-0000-4000-8000-000000000001'
let mockSite = liveSite, mockActor = 'actor-1', mockAllowed = true, width = 1440
let mockVerified = true
jest.mock('@/app/context/SiteContext', () => ({ useOptionalSite: () => ({ currentSite: { id: mockSite } }) }))
jest.mock('@/app/context/ScreenAccessContext', () => ({ useOptionalScreenAccess: () => ({ isReady: true,
  verifiedWorkspaceLists: mockVerified ? { siteId: liveSite, actorId: mockActor } : undefined,
  canAccessNavKey: (key: string) => mockAllowed || !['robots', 'aiWorkspace'].includes(key) }) }))

function Workspace({ sidebarWidth = 0 }: { sidebarWidth?: number }) {
  return <WorkspaceWithAssistant sidebarWidth={sidebarWidth} topbar={<header><HelpButton /></header>}>
    <main><input aria-label="Page draft" /></main>
  </WorkspaceWithAssistant>
}
const help = () => screen.getByRole('button', { name: 'Help' })
const pane = () => screen.getByRole('complementary', { name: 'Screen help' })
const generalFrame = () => screen.queryByTitle('Robots conversation')
function goTo(path: string, query = '') {
  jest.mocked(usePathname).mockReturnValue(path)
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams(query) as ReturnType<typeof useSearchParams>)
}
beforeEach(() => {
  width = 1440; mockSite = liveSite; mockActor = 'actor-1'; mockAllowed = true; mockVerified = true
  goTo('/chat')
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width, top: 0 } as DOMRect))
})
afterEach(() => jest.restoreAllMocks())

test('Help pairs the demo preview with the editable page; close restores width, draft and keyboard focus', async () => {
  mockSite = 'demo-saas-en-123'
  render(<Workspace />)
  const page = screen.getByRole('main'), draft = screen.getByLabelText('Page draft')
  expect(screen.queryByLabelText('Screen help')).toBeNull()
  fireEvent.click(help())
  expect(pane().querySelector('header')).toBeNull()
  expect(pane().parentElement).toHaveAttribute('data-assistant-layout', 'paired')
  expect(pane().parentElement).toContainElement(page)
  expect(page.closest('[inert], [aria-hidden="true"]')).toBeNull()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(await screen.findByLabelText('Demo assistant message')).toBeDisabled()
  const composer = screen.getByLabelText('Demo assistant message').closest('.chat-input-container')
  expect(composer).toHaveClass('absolute', 'bottom-0')
  const shortcuts = screen.getByRole('region', { name: 'Quick start' })
  expect(composer).toContainElement(shortcuts)
  expect(shortcuts).toContainElement(screen.getByRole('tablist', { name: 'Quick start categories' }))
  expect(screen.getByRole('button', { name: 'Dictate a request' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Attach file' })).toBeDisabled()
  const send = screen.getByRole('button', { name: 'Send' })
  expect(composer).toContainElement(send)
  expect(send).toBeVisible()
  expect(send).toBeDisabled()
  expect(send).toHaveClass('btn-primary')
  expect(composer?.querySelector('input[type="file"], form')).toBeNull()
  expect(generalFrame()).toBeNull()
  fireEvent.change(draft, { target: { value: 'unsaved' } })
  fireEvent.keyDown(screen.getByRole('separator'), { key: 'End' })
  expect(pane()).toHaveStyle({ width: '520px' })
  fireEvent.keyDown(pane(), { key: 'Escape' })
  expect(document.querySelector('[data-assistant-layout]')).toBeNull()
  expect(help()).toHaveFocus()
  expect(screen.getByLabelText('Page draft')).toBe(draft)
  expect(draft).toHaveValue('unsaved')
})

test('uses only the content area when two columns cannot fit and returns to paired without reloading Robots', () => {
  width = 1200
  const view = render(<Workspace sidebarWidth={256} />)
  fireEvent.click(help())
  const frame = generalFrame()
  expect(pane().parentElement).toHaveAttribute('data-assistant-layout', 'single')
  expect(frame).toHaveAttribute('src', '/robots?instance=new&artifact=true&help=true&helpScreen=chat')
  expect(help().closest('[inert]')).toBeNull()
  view.rerender(<Workspace sidebarWidth={64} />)
  expect(pane().parentElement).toHaveAttribute('data-assistant-layout', 'paired')
  expect(generalFrame()).toBe(frame)
  fireEvent.click(screen.getByRole('button', { name: 'Close help' }))
  expect(generalFrame()).toBeNull()
})

test('navigation, actor/site changes and lost access retire the general conversation', () => {
  const view = render(<Workspace />)
  for (const change of [() => jest.mocked(usePathname).mockReturnValue('/orders'), () => { mockActor = 'actor-2' },
    () => { mockSite = 'demo-habituall' }]) {
    fireEvent.click(help()); expect(generalFrame()).toBeInTheDocument()
    change(); view.rerender(<Workspace />)
    expect(screen.queryByLabelText('Screen help')).toBeNull()
  }
  mockSite = liveSite; view.rerender(<Workspace />); fireEvent.click(help())
  mockAllowed = false; view.rerender(<Workspace />)
  expect(generalFrame()).toBeNull(); expect(screen.queryByLabelText('Screen help')).toBeNull()
  fireEvent.click(help())
  expect(within(pane()).queryByRole('tab', { name: 'Ask assistant' })).toBeNull()
  mockAllowed = true; view.rerender(<Workspace />); expect(generalFrame()).toBeNull()
})

test('passes a public detail label through a stable frame, never its record ID, title or filters', () => {
  goTo('/orders/order-a', 'title=Private&customer=person-a')
  const view = render(<Workspace />); fireEvent.click(help())
  const frame = screen.getByTitle('Robots conversation'), session = frame.getAttribute('data-robots-session')
  expect(frame).toHaveAttribute('src', '/robots?instance=new&artifact=true&help=true&helpScreen=orders&originScreen=orders.detail')
  expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
  expect(frame).toHaveAttribute('data-robots-help', 'true')
  expect(frame).not.toHaveProperty('helpConversationKey')
  expect(frame).toHaveAttribute('data-robots-actor', mockActor); expect(frame).toHaveAttribute('data-robots-site', liveSite)
  expect(session).toMatch(/^[a-f0-9-]{36}$/)
  goTo('/orders/order-a', 'customer=person-b'); view.rerender(<Workspace />)
  expect(generalFrame()).toBe(frame)
  fireEvent.click(screen.getByRole('button', { name: 'Close help' })); fireEvent.click(help())
  expect(generalFrame()).toHaveAttribute('data-robots-session', session)
  goTo('/orders/order-b'); view.rerender(<Workspace />)
  expect(generalFrame()).toBeNull(); fireEvent.click(help())
  expect(generalFrame()).not.toHaveAttribute('data-robots-session', session)
  expect(generalFrame()).toHaveAttribute('src', frame.getAttribute('src'))
})

test('the demo switches contextual shortcut categories without switching its conversation', async () => {
  mockSite = 'demo-saas-en-123'
  goTo('/chat')
  render(<Workspace />)
  fireEvent.click(help())
  expect(pane().querySelector('header')).toBeNull()
  const composer = await screen.findByLabelText('Demo assistant message')
  const shortcuts = within(screen.getByRole('region', { name: 'Quick start' }))
  const action = getWorkspaceToolActions('chat')[0]
  fireEvent.click(shortcuts.getByRole('button', { name: action.label }))
  const draft = (composer as HTMLTextAreaElement).value
  expect(draft).toBe(action.prompt)
  fireEvent.mouseDown(shortcuts.getByRole('tab', { name: 'FAQ' }), { button: 0, ctrlKey: false })
  expect(shortcuts.queryByRole('button', { name: action.label })).toBeNull()
  const [question, instructions] = operationsFaqs.chat.entries[0]
  const guide = shortcuts.getByRole('button', { name: question })
  const label = within(guide).getByText(question)
  expect(label).toHaveClass('truncate')
  Object.defineProperties(label, { clientWidth: { value: 100 }, scrollWidth: { value: 200 } })
  fireEvent.pointerMove(guide, { pointerType: 'mouse' })
  expect(await screen.findByRole('tooltip')).toHaveTextContent(question)
  fireEvent.click(guide)
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  expect(screen.getByText(typeof instructions === 'string' ? instructions : instructions[0])).toBeVisible()
  expect(composer).toBeVisible()
  expect(composer).toHaveValue(draft)
  expect(generalFrame()).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Close guide' }))
  expect(screen.queryByRole('dialog', { name: question })).toBeNull()
})

test('Content exposes the complete permitted Ask list without sending when an overflow action is picked', async () => {
  mockSite = 'demo-saas-en-123'
  goTo('/content')
  render(<Workspace />)
  fireEvent.click(help())
  const composer = await screen.findByLabelText('Demo assistant message')
  const actions = getWorkspaceToolActions('content')
  const quick = within(screen.getByRole('tabpanel', { name: 'Quick actions' }))
  for (const action of actions.slice(0, 4)) expect(quick.getByRole('button', { name: action.label })).toBeVisible()
  expect(quick.queryByRole('button', { name: 'Show all' })).toBeNull()
  fireEvent.click(within(pane()).getByRole('button', { name: 'Show all' }))
  const more = within(screen.getByRole('dialog', { name: 'All quick actions' }))
  for (const action of actions) expect(more.getByRole('button', { name: action.label })).toBeVisible()
  const last = actions[actions.length - 1]
  fireEvent.click(more.getByRole('button', { name: last.label }))
  expect(composer).toHaveValue(last.prompt)
  expect(screen.queryByRole('dialog', { name: 'All quick actions' })).toBeNull()
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'FAQ' }), { button: 0, ctrlKey: false })
  expect(within(pane()).queryByRole('button', { name: 'Show all' })).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})

test('changing /robots modes retires the old embed and Robots shows FAQs without a header', () => {
  goTo('/robots', 'mode=imprenta&instance=first')
  const view = render(<Workspace />)
  fireEvent.click(help())
  const oldFrame = generalFrame()
  goTo('/robots', 'mode=workflow&instance=first')
  view.rerender(<Workspace />)
  expect(oldFrame).not.toBeInTheDocument()
  fireEvent.click(help())
  expect(pane().querySelector('header')).toBeNull()
  expect(generalFrame()).toHaveAttribute('src', expect.stringContaining('helpScreen=workflows'))
  goTo('/robots', 'instance=first')
  view.rerender(<Workspace />)
  fireEvent.click(help())
  const robotsHelp = within(pane())
  expect(pane().querySelector('header')).toBeNull()
  expect(robotsHelp.queryByText('Help with AI Workspace')).not.toBeInTheDocument()
  expect(robotsHelp.getByRole('button', { name: 'Should I start a new conversation or continue this one?' })).toBeVisible()
  expect(robotsHelp.queryByRole('tab')).toBeNull()
  expect(generalFrame()).toBeNull()
  fireEvent.click(robotsHelp.getByRole('button', { name: 'Close help' }))
  expect(screen.queryByRole('complementary', { name: 'Screen help' })).not.toBeInTheDocument()
})

test('static FAQs do not require verified assistant access and do not appear inside the embedded frame', () => {
  mockVerified = false
  goTo('/robots', 'mode=workflow')
  const view = render(<Workspace />)
  fireEvent.click(help())
  expect(within(pane()).getByRole('heading', { name: 'Help with Workflows' }).closest('header')).toHaveClass('border-b')
  expect(within(pane()).getByRole('button', { name: 'Set a schedule or event' })).toBeVisible()
  expect(within(pane()).queryByRole('tab')).toBeNull()
  expect(generalFrame()).toBeNull()
  goTo('/robots', 'instance=new&artifact=true&help=true')
  view.rerender(<Workspace />)
  expect(screen.queryByRole('button', { name: 'Help' })).toBeNull()
})