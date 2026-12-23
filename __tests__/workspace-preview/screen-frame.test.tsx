import { act, render, screen } from '@testing-library/react'
import { usePathname, useSearchParams } from 'next/navigation'
import { AppStartupFallback, WorkspaceLocaleFrame } from '@/app/components/navigation/WorkspaceShellFallback'
import { LocalePendingFrame } from '@/app/components/locale/LocalePendingFrame'
import { renderToStaticMarkup } from 'react-dom/server.node'
import LeadsLoading from '@/app/leads/loading'
import { LeadsTableSkeleton } from '@/app/leads/components/LeadsTableSkeleton'
import { WorkspaceScreenFrame } from '@/app/workspace-preview/WorkspaceScreenFrame'
import { workspacePreviewRoute } from '@/app/workspace-preview/routes'

const shapes = [
  ['/leads', 'tbody tr', 8], ['/deals', '.w-80', 6], ['/control-center', '.w-80', 4],
  ['/orders', '.w-72', 5], ['/order-lines', 'tbody tr', 7], ['/quotations', 'thead th', 5],
  ['/subscriptions', 'thead th', 6], ['/bills', 'thead th', 5], ['/inventory', '.h-12', 2],
  ['/inventory/movements', 'tbody td', 42], ['/inventory/transfers', 'tbody td', 42],
  ['/shipments', 'thead th', 7], ['/reservations', 'thead th', 5], ['/suppliers', 'thead th', 4],
  ['/purchases/requests', 'thead th', 6], ['/purchases/tenders', 'thead th', 4],
  ['/robots?mode=workflow', 'svg path', 2], ['/campaigns', 'thead th', 6], ['/segments', 'thead th', 5],
  ['/assets', '.aspect-square', 8], ['/content', '[data-status]', 5], ['/promotions', 'thead th', 6],
  ['/catalog', '.h-12', 5], ['/catalog/modifier-groups', 'thead th', 2], ['/price-lists', 'tbody tr', 5],
  ['/records', 'thead th', 5], ['/requirements', 'thead th', 6], ['/agents', '.rounded-2xl', 6],
] as const

function navigate(url: string) {
  const [path, search = ''] = url.split('?')
  jest.mocked(usePathname).mockReturnValue(path)
  jest.mocked(useSearchParams).mockReturnValue(new URLSearchParams(search) as ReturnType<typeof useSearchParams>)
  return workspacePreviewRoute(path, search)
}

it.each(shapes)('keeps the same inert shape on %s from shell to access check', async (url, selector, count) => {
  const route = navigate(url)!
  const view = await act(async () => render(<AppStartupFallback />))
  const shell = view.container.querySelector('[data-workspace-frame]')!
  expect(shell.querySelectorAll(selector)).toHaveLength(count)
  view.rerender(<WorkspaceScreenFrame screen={route.screen} />)
  expect(shell.innerHTML).toContain(view.container.innerHTML)
  expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true')
  expect(view.container.textContent).toBe('')
  expect(view.container.querySelector('a,button,input,select,textarea,[tabindex]')).toBeNull()
  expect(view.container.querySelector('.animate-pulse')).not.toBeNull()
})

it.each(shapes)('does not duplicate %s in the hidden locale mask during SSR', (url, selector, count) => {
  const route = navigate(url)!
  const html = renderToStaticMarkup(<LocalePendingFrame fallback={<WorkspaceLocaleFrame />}>
    <WorkspaceScreenFrame screen={route.screen} />
  </LocalePendingFrame>)
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (route.screen === 'campaigns') {
    expect(doc.querySelectorAll('[data-campaign-pending]')).toHaveLength(1)
    expect(doc.querySelectorAll('[data-campaign-pending] .grid')).toHaveLength(count)
    expect(doc.querySelector('table, [class~="w-[320px]"]')).toBeNull()
  } else {
    expect(doc.querySelectorAll(selector)).toHaveLength(count)
  }
  expect(doc.querySelector('.locale-pending-frame .animate-pulse')).toBeNull()
})

it.each(['/settings?tab=team', '/dashboard?tab=sales', '/robots?mode=imprenta', '/robots?mode=workflow'])(
  'does not guess a tab or mode before the query is resolved on %s', url => {
    navigate(url)
    const waiting = new Promise(() => {})
    jest.mocked(useSearchParams).mockImplementation(() => { throw waiting })
    const { container } = render(<AppStartupFallback />)
    expect(container.querySelector('[data-workspace-frame="initial"]')).toBeInTheDocument()
    expect(container.querySelector('[data-loading-report],[data-shell-settings],[data-workspace-skeleton],.animate-pulse')).toBeNull()
  },
)

it('mounts only the current campaign layout, including after a viewport change', () => {
  const original = window.matchMedia
  const viewport = original('(max-width: 767px)')
  const notify = new Set<() => void>()
  let mobile = true
  window.matchMedia = () => ({ ...viewport, get matches() { return mobile },
    addEventListener: (_: string, listener: EventListenerOrEventListenerObject) => notify.add(listener as () => void),
    removeEventListener: (_: string, listener: EventListenerOrEventListenerObject) => notify.delete(listener as () => void),
  } as MediaQueryList)
  try {
    const { container, unmount } = render(<WorkspaceScreenFrame screen="campaigns" />)
    expect(container.querySelector('table')).toBeNull()
    expect(container.querySelectorAll('[class~="w-[320px]"]')).toHaveLength(5)
    act(() => { mobile = false; notify.forEach(fn => fn()) })
    expect(container.querySelectorAll('table')).toHaveLength(1)
    expect(container.querySelector('[class~="w-[320px]"]')).toBeNull()
    unmount()
    expect(notify.size).toBe(0)
  } finally { window.matchMedia = original }
})

it('uses the live Leads table through the Next route fallback too', () => {
  const view = render(<LeadsTableSkeleton />)
  const table = view.container.innerHTML
  view.rerender(<LeadsLoading />)
  expect(view.container.innerHTML).toContain(table)
  const loading = view.container.innerHTML
  view.rerender(<WorkspaceScreenFrame screen="leads" />)
  expect(view.container.innerHTML).toBe(loading)
})

it.each(['/robots?artifact=true', '/orders/detail', '/shop/store', '/pos'])(
  'does not apply a workspace list to %s', async url => {
    expect(navigate(url)).toBeUndefined()
    const { container } = await act(async () => render(<AppStartupFallback />))
    expect(container.querySelector('table,[data-workspace-skeleton]')).toBeNull()
  },
)