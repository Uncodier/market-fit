import { fireEvent, render, screen } from '@testing-library/react'
import { useSearchParams } from 'next/navigation'
import InvitationPage from '@/app/auth/ownership-invitation/page'
import { createClient } from '@/lib/supabase/client'
import { resolvePostAuthRedirect, resolveSetPasswordRedirect } from '@/lib/auth/post-auth-redirect'

jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
const id = '5dced1b8-204c-4046-8d79-9d800ec76aaa'
const path = `/auth/ownership-invitation?invitationId=${id}`
const fetchMock = global.fetch as jest.Mock
const setSession = jest.fn()

beforeEach(() => {
  fetchMock.mockReset()
  setSession.mockReset().mockResolvedValue({ error: null })
  ;(createClient as jest.Mock).mockReturnValue({ auth: { setSession } })
  ;(useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams({ invitationId: id }))
  window.history.replaceState(null, '', path)
})

test('default Auth fragment establishes the recipient session, scrubs credentials, previews, and waits for consent', async () => {
  window.history.replaceState(null, '', path + '#access_token=mock-access&refresh_token=mock-refresh&type=invite')
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ email: 'recipient@example.invalid', siteName: 'Example site' }) })
  fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, siteId: id }) })
  render(<InvitationPage />)
  const accept = await screen.findByRole('button', { name: 'Accept ownership' })
  expect(window.location.hash).toBe('')
  expect(setSession).toHaveBeenCalledWith({ access_token: 'mock-access', refresh_token: 'mock-refresh' })
  expect(screen.getByText('Example site')).toBeVisible()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock).toHaveBeenCalledWith(`/api/sites/transfer-ownership/accept?invitationId=${id}`, { cache: 'no-store' })
  const setupHref = screen.getByRole('link', { name: /password first/ }).getAttribute('href')!
  expect(resolveSetPasswordRedirect(new URL(setupHref, 'https://example.invalid').searchParams)).toBe(path)
  fireEvent.click(accept)
  expect(await screen.findByRole('link', { name: 'View projects' })).toBeVisible()
  expect(fetchMock).toHaveBeenLastCalledWith('/api/sites/transfer-ownership/accept', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ invitationId: id }),
  })
})

test('unsigned access preserves only the review path across sign-in', async () => {
  fetchMock.mockResolvedValue({ ok: false, status: 401 })
  render(<InvitationPage />)
  expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', `/auth?returnTo=${encodeURIComponent(path)}`)
  expect(resolvePostAuthRedirect(path)).toBe(path)
  expect(resolvePostAuthRedirect(path + '&siteId=other')).toBe('/projects')
  expect(screen.queryByRole('button', { name: 'Accept ownership' })).not.toBeInTheDocument()
})

test('failed recipient preview never enables acceptance', async () => {
  fetchMock.mockResolvedValue({ ok: false, status: 409 })
  render(<InvitationPage />)
  expect(await screen.findByRole('alert')).toHaveTextContent('invitation is unavailable')
  expect(screen.queryByRole('button', { name: 'Accept ownership' })).not.toBeInTheDocument()
  expect(setSession).not.toHaveBeenCalled()
})