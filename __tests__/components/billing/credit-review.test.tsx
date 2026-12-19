import { render, screen, fireEvent } from '@testing-library/react'
import { CreditReview } from '@/app/components/billing/credit-review'

it('keeps the credit review separate from confirmed payment, including during submission', () => {
  const props = { open: true, onOpenChange: jest.fn(), price: 49.25, credits: 52, pricePerCredit: 0.95,
    handleSubmit: jest.fn(), paymentMethod: <p>Saved card</p>, t: () => '' }
  const view = render(<CreditReview {...props} isSubmitting={false} />)
  expect(screen.getByRole('dialog', { name: '52 Credits' })).toBeVisible()
  expect(screen.getByAltText('Makinari')).toBeVisible()
  expect(screen.getByText('Saved card')).toBeVisible()
  expect(screen.getByText('$49.25')).toBeVisible()
  expect(screen.queryByText('Purchase confirmed')).toBeNull()
  expect(props.handleSubmit).not.toHaveBeenCalled()
  const pay = screen.getByRole('button', { name: 'Continue to Payment' })
  expect(pay.closest('[data-slot="dialog-footer"]')).not.toBeNull()
  fireEvent.click(pay)
  view.rerender(<CreditReview {...props} isSubmitting />)
  expect(screen.getByRole('button', { name: 'Processing...' })).toBeDisabled()
  expect(props.handleSubmit).toHaveBeenCalledTimes(1)
})