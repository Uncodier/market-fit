/** @jest-environment jsdom */
import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import '@testing-library/jest-dom'
import { LaunchButton } from '@/app/buy/[plan]/launch-button'
import { LifetimeAgreement } from '@/app/buy/[plan]/lifetime-agreement'
import terms from '@/config/lifetime-license-terms.json'

jest.mock('@/app/components/ui/button', () => ({
  Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  buttonVariants: () => '',
}))

afterEach(() => { jest.restoreAllMocks() })

it('lets a buyer review, accept and withdraw the current agreement without starting checkout', () => {
  const request = jest.spyOn(global, 'fetch')
  render(<LaunchButton plan="founder" stage={0}><LifetimeAgreement /></LaunchButton>)
  const checkout = screen.getByRole('button', { name: 'Continue to Stripe' })
  const checkbox = screen.getByRole('checkbox', { name: 'I accept the Lifetime License Agreement' })
  const review = screen.getByRole('button', { name: 'Lifetime License Agreement' })
  expect(checkbox).not.toBeChecked()
  expect(checkout).toBeDisabled()
  fireEvent.click(review)
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText(/Founder Lifetime is listed as Engine Lifetime/)).toBeVisible()
  expect(dialog.getByText(`Lifetime License Agreement · Version ${terms.version} · December 19, 2026`)).toBeVisible()
  expect(dialog.getByRole('table')).toBeVisible()
  expect(dialog.getByRole('heading', { name: /10. Liability/ })).toBeVisible()
  expect(dialog.getByRole('link', { name: 'Open in a new tab' })).toHaveAttribute('href', terms.url)
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(checkbox).not.toBeChecked()
  expect(checkout).toBeDisabled()
  fireEvent.click(review)
  fireEvent.click(screen.getByRole('button', { name: 'Accept agreement' }))
  expect(checkbox).toBeChecked()
  expect(checkout).toBeEnabled()
  fireEvent.click(checkbox)
  expect(checkout).toBeDisabled()
  expect(request).not.toHaveBeenCalled()
})

it('sends only the stage and accepted version and allows retry after a failed checkout', async () => {
  const request = jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Offline'))
  render(<LaunchButton plan="business" stage={2}><LifetimeAgreement /></LaunchButton>)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Stripe' }))
  expect(request).toHaveBeenCalledWith('/api/licenses/launch/business', {
    method: 'POST', redirect: 'error',
    headers: { 'x-launch-stage': '2', 'x-accepted-lifetime-terms': terms.version },
  })
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to start checkout')
  expect(screen.getByRole('button', { name: 'Continue to Stripe' })).toBeEnabled()
})