import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { createClient } from '@/lib/supabase/client'
import BillingPage from '@/app/billing/page'
import { useSite } from '@/app/context/SiteContext'
import { useOptionalPermissions } from '@/app/context/PermissionContext'
import { useSearchParams } from 'next/navigation'

jest.mock('@/app/context/SiteContext', () => ({ useSite: jest.fn() }))
jest.mock('@/lib/supabase/client', () => ({ createClient: jest.fn() }))
jest.mock('@/app/components/auth/auth-context', () => ({ useAuthContext: () => ({ user: null, isLoading: false }) }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: (key: string) => key.startsWith('billing.emergencyAccess.') ? key : '' }) }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), useSearchParams: jest.fn(() => null) }))
jest.mock('@/app/billing/use-billing-target', () => ({ useBillingTarget: () => ({ pending: false, error: null, requestedId: null }) }))
jest.mock('@/app/create-site/site-setup-tracking', () => ({ SiteSetupTracking: () => null }))
jest.mock('@/app/context/PermissionContext', () => ({ useOptionalPermissions: jest.fn(() => null) }))
jest.mock('@/app/components/billing/billing-form', () => ({ BillingForm: ({ initialData }: { initialData: { plan: string } }) => <div data-plan={initialData.plan}>Subscription controls</div> }))
jest.mock('@/app/components/billing/startup-trial-card', () => ({ StartupTrialCard: ({ siteId, recoveryScope }: { siteId: string; recoveryScope?: string }) => <div data-testid="startup-trial-card" data-recovery={!!recoveryScope}>Trial for {siteId}</div> }))
jest.mock('@/app/components/billing/payment-history', () => ({ PaymentHistory: () => null }))
jest.mock('@/app/components/billing/credit-usage-history', () => ({ CreditUsageHistory: () => null }))
jest.mock('@/app/components/ui/quick-nav', () => ({ QuickNav: () => null }))
jest.mock('@/app/components/ui/sticky-header', () => ({ StickyHeader: ({ children }: { children: React.ReactNode }) => children }))

beforeAll(() => {
  window.matchMedia = jest.fn(query => ({ matches: true, media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(), addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn() }))
})

const invoice = {
  id: 'failed-id', transaction_type: 'subscription', created_at: '2026-12-24T12:00:00Z',
  status: 'failed', amount: 99, details: { stripe_invoice_id: 'in_first' },
}

function selectSite(id: string, role = 'admin', permissionSite = id) {
  jest.mocked(useSite).mockReturnValue({ currentSite: {
    id, billing_read_status: 'loaded', billing: { stripe_customer_id: 'cus_current', paid_subscription_invoice_id: 'in_paid' },
  }, requestScope: { siteId: id, actorId: 'manager' }, isLoading: false } as never)
  jest.mocked(useOptionalPermissions).mockReturnValue({ siteId: permissionSite, capabilities: { role }, can: () => true } as never)
}

function mockInvoices() {
  const query = {
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), in: jest.fn().mockReturnThis(),
    gt: jest.fn().mockReturnThis(), not: jest.fn().mockReturnThis(), order: jest.fn(),
  }
  jest.mocked(createClient).mockReturnValue({ from: jest.fn(() => query) } as never)
  return query
}

it('puts outstanding invoices before other billing controls and opens only the requested payment', async () => {
  selectSite('site-a')
  const query = mockInvoices()
  query.order.mockResolvedValue({ data: [
    invoice,
    { ...invoice, id: 'pending-id', status: 'pending', amount: 28, details: { stripe_invoice_id: 'in_second' } },
    { ...invoice, id: 'paid', status: 'completed' },
    { ...invoice, id: 'zero', amount: 0 },
    { ...invoice, id: 'invalid', details: { stripe_invoice_id: 'not-an-invoice' } },
    { ...invoice, id: 'settled', details: { stripe_invoice_id: 'in_paid' } },
    { ...invoice, id: 'former', details: { stripe_invoice_id: 'in_old', stripe_customer_id: 'cus_old' } },
  ] })
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ status: 409 } as Response)
  try {
    render(<BillingPage />)
    const title = await screen.findByRole('heading', { name: 'Bring your account up to date' })
    expect(title.compareDocumentPosition(screen.getByTestId('startup-trial-card')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(query.eq).toHaveBeenCalledWith('site_id', 'site-a')
    expect(query.in).toHaveBeenCalledWith('status', ['failed', 'pending'])
    expect(screen.getAllByRole('button', { name: 'Pay now' })).toHaveLength(2)
    const row = screen.getByText('$28.00').closest('li')!
    expect(within(row).getByText('Pending')).toBeVisible()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/stripe/invoice-url', expect.anything())
    await act(async () => { fireEvent.click(within(row).getByRole('button', { name: 'Pay now' })) })
    expect(fetchMock).toHaveBeenCalledWith('/api/stripe/invoice-url', expect.objectContaining({
      body: JSON.stringify({ purpose: 'pay', siteId: 'site-a', paymentId: 'pending-id' }),
    }))
  } finally { fetchMock.mockRestore() }
})

it('does not read invoices without a matching manager or show stale results after a site change', async () => {
  const query = mockInvoices()
  selectSite('site-a', 'collaborator')
  const view = render(<BillingPage />)
  selectSite('site-a', 'owner', 'site-b')
  view.rerender(<BillingPage />)
  expect(query.order).not.toHaveBeenCalled()
  let finish!: (result: unknown) => void
  query.order.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ data: [] })
  selectSite('site-a', 'owner')
  view.rerender(<BillingPage />)
  selectSite('site-b', 'owner')
  view.rerender(<BillingPage />)
  await act(async () => { finish({ data: [invoice] }) })
  expect(query.order).toHaveBeenCalledTimes(2)
  expect(screen.queryByText('Bring your account up to date')).not.toBeInTheDocument()
})

it('shows the credit history table skeleton while a direct link waits for the workspace', () => {
  jest.mocked(useSite).mockReturnValue({ currentSite: null, isLoading: true } as never)
  jest.mocked(useSearchParams).mockReturnValueOnce(new URLSearchParams('tab=credit_history') as ReturnType<typeof useSearchParams>)
  render(<BillingPage />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading credit history...')
  expect(screen.getByRole('table').querySelectorAll('tbody > tr')).toHaveLength(10)
})

it('blocks subscription controls on financial read errors, not on confirmed monthly billing', () => {
  jest.mocked(useSite).mockReturnValue({ currentSite: { id: 'site-monthly', billing_read_status: 'unavailable' }, isLoading: false } as never)
  const view = render(<BillingPage />)
  expect(screen.getByRole('alert')).toHaveTextContent('does not mean your subscription is unpaid')
  expect(screen.getByRole('button', { name: 'Retry loading billing' })).toBeInTheDocument()
  expect(screen.queryByText('Subscription controls')).not.toBeInTheDocument()
  jest.mocked(useSite).mockReturnValue({ currentSite: {
    id: 'site-monthly', billing_read_status: 'loaded', billing: { plan: 'foundry', billing_interval: 'month', credits_available: 42 },
  }, isLoading: false } as never)
  view.rerender(<BillingPage />)
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(screen.getByText('Subscription controls')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /Choose a license/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Lifetime license agreement' })).not.toBeInTheDocument()
  expect(screen.getByTestId('startup-trial-card')).toHaveTextContent('Trial for site-monthly')
  expect(screen.getByTestId('startup-trial-card').compareDocumentPosition(screen.getByText('Subscription controls')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('requests recovery only for the selected site with a non-renewing Stripe binding', () => {
  const site = { id: 'site-a', billing_read_status: 'loaded', billing: { plan: 'commission', stripe_customer_id: 'cus_owned', auto_renew: false } }
  const select = (siteId: string, billing = site.billing) => jest.mocked(useSite).mockReturnValue({
    currentSite: { ...site, billing }, requestScope: { siteId, actorId: 'owner' }, isLoading: false,
  } as never)
  select('site-a')
  const view = render(<BillingPage />)
  expect(screen.getByTestId('startup-trial-card')).toHaveAttribute('data-recovery', 'true')
  expect(screen.getByText('Subscription controls')).toHaveAttribute('data-plan', 'commission')
  select('site-b')
  view.rerender(<BillingPage />)
  expect(screen.getByTestId('startup-trial-card')).toHaveAttribute('data-recovery', 'false')
  select('site-a', { ...site.billing, auto_renew: true })
  view.rerender(<BillingPage />)
  expect(screen.getByTestId('startup-trial-card')).toHaveAttribute('data-recovery', 'false')
})

it('offers emergency access only for the selected primary owner and a past-due monthly billing read', async () => {
  mockInvoices().order.mockResolvedValue({ data: [] })
  const id = 'site-a'
  const billing = { plan: 'commission', subscription_status: 'past_due', billing_interval: 'month' }
  const renderScope = (actorId: string, changes = {}) => {
    jest.mocked(useSite).mockReturnValue({
      currentSite: { id, user_id: 'primary', billing_read_status: 'loaded', billing: { ...billing, ...changes } },
      requestScope: { siteId: id, actorId }, isLoading: false, refreshSiteBilling: jest.fn(),
    } as never)
  }
  jest.mocked(useOptionalPermissions).mockReturnValue({ siteId: id, capabilities: { role: 'owner' }, can: () => true } as never)
  const action = () => screen.queryByRole('button', { name: 'billing.emergencyAccess.request' })
  renderScope('delegated')
  const view = render(<BillingPage />)
  expect(action()).not.toBeInTheDocument()
  renderScope('primary', { billing_interval: 'year' })
  view.rerender(<BillingPage />)
  expect(action()).not.toBeInTheDocument()
  renderScope('primary', { subscription_status: 'active' })
  view.rerender(<BillingPage />)
  expect(action()).not.toBeInTheDocument()
  renderScope('primary')
  await act(async () => { view.rerender(<BillingPage />) })
  expect(action()).toBeInTheDocument()
})