import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PayrollActionDialog } from '@/app/payroll/action-dialog'
import { LocalizationProvider } from '@/app/context/LocalizationContext'

it('validates its own form, guards busy dismissal and duplicate submissions, and retains failed input', async () => {
  let reject!: () => void
  const submit = jest.fn<Promise<void>,[FormData]>().mockImplementationOnce(() => new Promise<void>((_,r) => {reject = r})).mockResolvedValueOnce(undefined)
  const parent = jest.fn(e=>e.preventDefault())
  render(<LocalizationProvider preferredLocale="en"><form onSubmit={parent}><PayrollActionDialog title="Configure payroll" description="Review before saving." action="Save" failure="Not confirmed" submit={submit}>
    <label>Reference<input required name="reference"/></label>
  </PayrollActionDialog></form></LocalizationProvider>)
  const trigger = screen.getByRole('button',{name:'Configure payroll'}); fireEvent.click(trigger)
  const dialog = screen.getByRole('dialog',{name:'Configure payroll'}), save=within(dialog).getByRole('button',{name:'Save'})
  expect(document.querySelector('form form')).toBeNull()
  fireEvent.click(save); expect(submit).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Reference'),{target:{value:'record'}}); fireEvent.click(save)
  expect(save).toBeDisabled(); fireEvent.submit(save.closest('form')!); fireEvent.keyDown(dialog,{key:'Escape'})
  expect(submit).toHaveBeenCalledTimes(1); expect(dialog).toBeVisible(); expect(parent).not.toHaveBeenCalled()
  await act(async () => reject()); expect(within(dialog).getByRole('alert')).toHaveTextContent('Not confirmed')
  expect(screen.getByLabelText('Reference')).toHaveValue('record'); fireEvent.click(save)
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull()); expect(parent).not.toHaveBeenCalled()
  expect(trigger).toHaveFocus(); fireEvent.click(trigger); expect(screen.getByLabelText('Reference')).toHaveValue('')
})
