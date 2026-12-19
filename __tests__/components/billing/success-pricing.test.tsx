import React from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import BillingSuccessPage from '@/app/billing/success/page'

const mockBilling = { plan: 'engine', billing_interval: 'year', addons_count: 0, credits_available: 70,
  paid_subscription_invoice_id: '', paid_subscription_plan: '', paid_subscription_addons_count: 0 }
let mockQuery = 'plan=engine&billingInterval=month'
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }), useSearchParams: () => new URLSearchParams(mockQuery) }))
jest.mock('@/app/context/SiteContext', () => ({ useSite: () => ({ currentSite: { id: 'test-site', name: 'Example workspace', billing: mockBilling }, refreshSites: jest.fn(async () => undefined) }) }))
jest.mock('@/app/components/ui/use-btn-glass-motion', () => ({ useBtnGlassMotion: () => () => undefined }))
jest.mock('@/app/context/LocalizationContext', () => ({ useLocalization: () => ({ t: () => '', locale: 'en' }) }))

beforeEach(() => {
  mockQuery = 'plan=engine&billingInterval=month'
  Object.assign(mockBilling, { plan: 'engine', billing_interval: 'year', addons_count: 0,
    paid_subscription_invoice_id: '', paid_subscription_plan: '', paid_subscription_addons_count: 0 })
})

it('uses stored annual interval rather than the query for returned checkout pricing', async () => {
  render(<BillingSuccessPage />)
  await waitFor(() => expect(screen.getByText('$248.40/year')).toBeInTheDocument())
  expect(screen.getByText('$20.70/month equivalent · billed annually')).toBeInTheDocument()
  expect(screen.queryByText('$23/month')).not.toBeInTheDocument()
  expect(screen.queryByText(/is now active/)).not.toBeInTheDocument()
})

it('displays Reactor for an enterprise checkout without changing its price', async () => {
  mockQuery = 'plan=enterprise'
  mockBilling.plan = 'enterprise'
  render(<BillingSuccessPage />)
  await waitFor(() => expect(screen.getByText('$5,400.00/year')).toBeInTheDocument())
  expect(screen.getByText('Reactor Plan')).toBeInTheDocument()
  expect(screen.queryByText(/Enterprise/)).not.toBeInTheDocument()
})

it('does not present query plan price as settled before the record matches', async () => {
  mockBilling.plan = 'commission'
  render(<BillingSuccessPage />)
  await waitFor(() => expect(screen.getByText('Awaiting billing confirmation')).toBeInTheDocument())
  expect(screen.queryByText('$248.40/year')).not.toBeInTheDocument()
  mockBilling.plan = 'engine'
})

it('shows persisted free add-ons without presenting a plan upgrade or purchased credits', async () => {
  mockQuery = 'plan=commission&billingInterval=month&addonsCount=99'
  Object.assign(mockBilling, { plan: 'commission', addons_count: 2, paid_subscription_invoice_id: 'in_addons',
    paid_subscription_plan: 'commission', paid_subscription_addons_count: 2 })
  render(<BillingSuccessPage />)
  await waitFor(() => expect(screen.getByText('$216.00/year')).toBeInTheDocument())
  expect(screen.getByText('Free Plan')).toBeInTheDocument()
  expect(screen.getByText('Current add-ons: 2. Your base plan remains free.')).toBeInTheDocument()
  expect(screen.queryByText('Credits Purchased')).not.toBeInTheDocument()
})

it('does not treat a free-plan return URL as proof of add-on payment', async () => {
  mockQuery = 'plan=commission'
  mockBilling.plan = 'commission'
  render(<BillingSuccessPage />)
  await waitFor(() => expect(screen.getByText('Awaiting billing confirmation')).toBeInTheDocument())
  expect(screen.queryByText(/Your base plan remains free/)).not.toBeInTheDocument()
  expect(screen.queryByText('Payment Successful!')).not.toBeInTheDocument()
})

it('shows only recorded credits, amount and refreshed balance on the branded receipt', async () => {
  const original = global.fetch
  const receipt = '10000000-0000-4000-8000-000000000001'
  mockQuery = `receipt=${receipt}&credits=999`
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ confirmed: true, date: '2026-12-12T12:00:00Z', credits: 52, amount: 49.25 }) })) as unknown as typeof fetch
  try {
    render(<BillingSuccessPage />)
    expect(await screen.findByRole('heading', { name: '+52 Credits' })).toBeInTheDocument()
    expect(screen.getByAltText('Makinari')).toBeInTheDocument()
    expect(screen.getByText('$49.25')).toBeInTheDocument()
    expect(screen.getByText('70')).toBeInTheDocument()
    expect(screen.queryByText(/999/)).toBeNull()
    const footer = within(screen.getByRole('group', { name: 'Receipt actions' }))
    expect(footer.getByRole('link', { name: 'View payment history' })).toHaveAttribute('href', '/billing?tab=payment_history')
    expect(footer.getByRole('link', { name: 'Continue to Dashboard' })).toHaveAttribute('href', '/dashboard')
  } finally { global.fetch = original }
})

it.each(['credits=515', 'credits=NaN', 'plan=other', 'plan=engine&credits=52', ''])('does not confirm an unverified return query %s', async query => {
  mockQuery = query
  render(<BillingSuccessPage />)
  expect(await screen.findByText('Awaiting billing confirmation')).toBeInTheDocument()
  expect(screen.queryByText('Payment Successful!')).toBeNull()
  expect(screen.queryByText('New Balance')).toBeNull()
  expect(screen.queryByText('A receipt has been sent to your email')).toBeNull()
})