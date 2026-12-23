/** @jest-environment jsdom */
import React from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import '@testing-library/jest-dom'
import { LicenseInventory } from '@/app/licenses/license-inventory'
import { LicenseCard } from '@/app/licenses/license-card'
import { fetchRead } from '@/lib/http/fetch-read'
import { useAuthContext } from '@/app/components/auth/auth-context'
import type { PurchasedLicense } from '@/app/licenses/license-model'
import { RedeemPurchasedLicenseCard } from '@/app/components/billing/redeem-purchased-license-card'
import { DirectLicenseBillingNotice } from '@/app/components/billing/direct-license-billing-notice'

jest.mock('@/lib/http/fetch-read', () => ({ fetchRead: jest.fn() }))
jest.mock('@/app/components/auth/auth-context', () => ({ useAuthContext: jest.fn() }))
jest.mock('@/app/components/ui/button', () => ({ Button: ({ asChild, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { asChild?: boolean }) => asChild ? children : <button {...props}>{children}</button> }))

const actorId = '10000000-0000-4000-8000-000000000001'
const site = { id: '20000000-0000-4000-8000-000000000002', name: 'North Site' }
const license: PurchasedLicense = { id: '30000000-0000-4000-8000-000000000003', sku: 'engine_lifetime', site_id: null, status: 'active', current_period_end: null }
const onChange = jest.fn()
const signIn = (id: string, email = 'buyer@example.test') => jest.mocked(useAuthContext).mockReturnValue({ isLoading: false, user: { id, email, email_confirmed_at: '2026-01-01' } } as ReturnType<typeof useAuthContext>)
const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => body }) as Response

beforeEach(() => { jest.resetAllMocks(); signIn(actorId) })

it('shows redemption only after confirming an available purchase for the signed-in account', async () => {
  jest.mocked(fetchRead).mockResolvedValueOnce(reply({ actorId, licenses: [license], sites: [site] }))
  const card = render(<RedeemPurchasedLicenseCard />)
  expect(card.container).toBeEmptyDOMElement()
  const footer = within(await screen.findByRole('group', { name: 'Redemption actions' }))
  expect(fetchRead).toHaveBeenCalledWith('/api/licenses', expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }))
  expect(footer.getByRole('link', { name: 'Choose a license' })).toHaveAttribute('href', '/licenses')
  expect(footer.getByRole('link', { name: 'Lifetime license agreement' })).toHaveAttribute('href', 'https://www.makinari.com/terms/lifetime-licenses')
  card.rerender(<DirectLicenseBillingNotice plan="foundry" expired={false} />)
  const management = within(screen.getByRole('group', { name: 'License management' }))
  expect(management.getByRole('link', { name: 'Manage purchased licenses' })).toHaveAttribute('href', '/licenses')
  expect(management.getByRole('link', { name: 'Lifetime license agreement' })).toBeVisible()
})

it.each([
  ['no purchases', reply({ actorId, licenses: [], sites: [] })],
  ['assigned', reply({ actorId, licenses: [{ ...license, site_id: site.id }], sites: [site] })],
  ['expired', reply({ actorId, licenses: [{ ...license, status: 'expired' }], sites: [] })],
  ['suspended', reply({ actorId, licenses: [{ ...license, status: 'suspended' }], sites: [] })],
  ['revoked', reply({ actorId, licenses: [{ ...license, status: 'revoked' }], sites: [] })],
  ['different account', reply({ actorId: site.id, licenses: [license], sites: [] })],
  ['invalid inventory', reply({ actorId, licenses: [{ status: 'active' }], sites: [] })],
  ['lookup failed', reply({}, false)],
] as const)('keeps redemption hidden for %s', async (_, response) => {
  jest.mocked(fetchRead).mockResolvedValueOnce(response)
  const card = render(<RedeemPurchasedLicenseCard />)
  await act(async () => { await Promise.resolve() })
  expect(fetchRead).toHaveBeenCalledTimes(1)
  expect(card.container).toBeEmptyDOMElement()
})

it('does not check for purchases without a verified email', async () => {
  jest.mocked(useAuthContext).mockReturnValue({ user: { id: actorId, email: 'buyer@example.test' }, isLoading: false } as ReturnType<typeof useAuthContext>)
  const card = render(<RedeemPurchasedLicenseCard />)
  await act(async () => { await Promise.resolve() })
  expect(fetchRead).not.toHaveBeenCalled()
  expect(card.container).toBeEmptyDOMElement()
})

it('removes the previous email’s offer immediately and never shows lifetime terms for a monthly-only buyer', async () => {
  const monthly = { ...license, sku: 'credits_monthly', current_period_end: '2099-01-01T00:00:00Z' }
  jest.mocked(fetchRead).mockResolvedValueOnce(reply({ actorId, licenses: [monthly], sites: [] }))
    .mockResolvedValueOnce(reply({ actorId, licenses: [], sites: [] }))
  const card = render(<RedeemPurchasedLicenseCard />)
  expect(await screen.findByRole('link', { name: 'Choose a license' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'Lifetime license agreement' })).toBeNull()
  signIn(actorId, 'changed@example.test')
  card.rerender(<RedeemPurchasedLicenseCard />)
  expect(card.container).toBeEmptyDOMElement()
  await act(async () => { await Promise.resolve() })
  expect(fetchRead).toHaveBeenCalledTimes(2)
  expect(card.container).toBeEmptyDOMElement()
})

it('requires a deliberate site choice and trial conversion confirmation before activating', () => {
  render(<LicenseCard license={license} sites={[site]} busy={false} cancellationScheduled={false} onChange={onChange} />)
  const footer = within(screen.getByRole('group', { name: 'License actions' }))
  expect(footer.getByRole('button', { name: 'Activate license' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Site to activate'), { target: { value: site.id } })
  fireEvent.click(screen.getByRole('button', { name: 'Activate license' }))
  expect(screen.getByText(/expires unused trial credits/)).toBeVisible()
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.click(footer.getByRole('button', { name: 'Confirm activation' }))
  expect(onChange).toHaveBeenCalledWith('redeem', license, site.id)
})

it('only offers deactivation of a lifetime license on its currently managed site', () => {
  const own = { ...license, site_id: site.id }
  const card = (sites: typeof site[], purchased: PurchasedLicense) => <LicenseCard license={purchased} sites={sites} busy={false} cancellationScheduled={false} onChange={onChange} />
  const { rerender } = render(card([], own))
  expect(screen.getByText('20 promotional credits per month')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Lifetime license agreement' })).toHaveAttribute('href', 'https://www.makinari.com/terms/lifetime-licenses')
  expect(screen.queryByRole('button', { name: 'Deactivate license' })).toBeNull()
  rerender(card([site], own)); fireEvent.click(screen.getByRole('button', { name: 'Deactivate license' }))
  expect(screen.getByText(/lose the license benefits immediately/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Confirm deactivation' }))
  expect(onChange).toHaveBeenCalledWith('deactivate', own, site.id)
  rerender(card([site], { ...own, sku: 'credits_monthly' }))
  expect(screen.queryByRole('link', { name: 'Lifetime license agreement' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Deactivate license' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Stop renewal' }))
  expect(screen.getByText(/cancel your subscription at the end of its paid period/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Confirm cancellation' }))
  expect(onChange).toHaveBeenLastCalledWith('subscription', { ...own, sku: 'credits_monthly' }, site.id)
})

it('waits for a successful license list before showing an empty state and removes account data on sign-out', async () => {
  jest.mocked(fetchRead).mockResolvedValueOnce(reply({}, false)).mockResolvedValueOnce(reply({ actorId, licenses: [], sites: [] }))
  const { rerender } = render(<LicenseInventory actorId={actorId} />)
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Unable to load licenses'))
  expect(screen.queryByText(/No purchases found/)).toBeNull()
  fireEvent.click(screen.getByText('Refresh licenses'))
  expect(await screen.findByText(/No purchases found/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Refresh licenses' }).closest('[data-empty-card]')).not.toBeNull()
  signIn(site.id); rerender(<LicenseInventory actorId={actorId} />)
  expect(screen.queryByText(/No purchases found/)).toBeNull()
  expect(screen.getByText(/Your session changed/)).toBeVisible()
})

it('never renders another account’s in-flight inventory', async () => {
  jest.mocked(fetchRead).mockResolvedValue(reply({ actorId: site.id, licenses: [license], sites: [site] }))
  render(<LicenseInventory actorId={actorId} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Your account changed')
  expect(screen.queryByText('Engine Lifetime')).toBeNull()
})