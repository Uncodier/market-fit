import { act, fireEvent, render, screen } from '@testing-library/react'
import { DesktopPicker, postDesktop, selectedDesktop } from '@/app/components/simple-messages-view/desktop'

const scope = { userId: 'viewer', siteId: 'site', instanceId: 'instance' }
afterEach(() => { delete window.makinariDesktop })

it('does not render a local provider in a browser', () => {
  const { container } = render(<DesktopPicker {...scope} />)
  expect(container.childElementCount).toBe(0)
})

it('pins the native choice to this conversation until explicitly disconnected', async () => {
  let stopped: (id: string) => void = () => {}
  const revoke = jest.fn(), ask = jest.fn().mockResolvedValue({ success: true })
  window.makinariDesktop = { version: 1, choose: async () => 'grant', revoke, ask,
    onStop: fn => { stopped = fn; return jest.fn() } }
  render(<DesktopPicker {...scope} />)
  await act(async () => { fireEvent.click(screen.getByText('This device')) })
  expect(selectedDesktop('viewer', 'site', 'other')).toBeUndefined()
  expect(selectedDesktop('viewer', 'site', 'instance')).toBe('grant')
  const payload = { site_id: 'site', instance_id: 'instance', request_id: 'request', message: 'Read' }
  expect((await postDesktop('grant', 'viewer', payload, {})).success).toBe(true)
  act(() => stopped('grant'))
  expect(screen.getByRole('status').textContent).toContain('Disconnected')
  expect(selectedDesktop('viewer', 'site', 'instance')).toBe('grant')
  await act(async () => { fireEvent.click(screen.getByText('Cloud')) })
  expect(revoke).toHaveBeenCalledWith('grant')
  expect((await postDesktop('grant', 'viewer', payload, {})).execution_started).toBe(false)
  expect(ask).toHaveBeenCalledTimes(1)
})