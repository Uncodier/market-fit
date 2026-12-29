import { useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { ComposerAttachment } from '@/app/components/simple-messages-view/components/ComposerAttachment'
import { StepIndicator } from '@/app/components/simple-messages-view/components/StepIndicator'
import { useInstanceAssets } from '@/app/components/simple-messages-view/hooks/useInstanceAssets'

const mockUpload = jest.fn()
const mockSave = jest.fn()
const mockToast = jest.fn()
let report: (percent: number | null) => void
let insert: (event: object) => void
jest.mock('@/app/components/ui/use-toast', () => ({ useToast: () => ({ toast: mockToast }) }))
jest.mock('@/app/assets/actions', () => ({ createAsset: (data: object) => mockSave(data) }))
jest.mock('@/lib/supabase/upload-progress', () => ({
  trackedUploadBody: (file: File, callback: typeof report) => { report = callback; return file },
}))
jest.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    storage: { from: () => ({ upload: mockUpload, getPublicUrl: () => ({ data: { publicUrl: '/photo.png' } }) }) },
    from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [] }) }) }) }),
    channel: () => ({ on: (_: string, __: object, cb: typeof insert) => { insert = cb; return { subscribe: jest.fn() } } }),
    removeChannel: jest.fn(),
  }),
}))

function Widget({ instanceId = 'robot' }: { instanceId?: string }) {
  const [expanded, setExpanded] = useState(false)
  const { uploads, assets, uploadFiles } = useInstanceAssets({ siteId: 'site', instanceId, onUploadStart: () => setExpanded(true) })
  return <>
    <ComposerAttachment multiple disabled={!!uploads.length} onFiles={uploadFiles} />
    <StepIndicator steps={[]} instancePlans={[]} expanded={expanded} allCompleted assets={assets} uploads={uploads}
      onToggleExpanded={() => setExpanded(!expanded)} onEditStep={jest.fn()} onDeleteStep={jest.fn()}
      onToggleStepStatus={jest.fn()} canEditOrDeleteStep={() => false} />
  </>
}

const photo = new File(['png'], 'photo.png', { type: 'image/png' })
const notes = new File(['notes'], 'notes.txt', { type: 'text/plain' })
const pick = (...files: File[]) => fireEvent.change(screen.getByLabelText('Attach file', { selector: 'input' }), { target: { files } })
const progress = () => screen.getByRole('progressbar', { name: /photo.png/ })

beforeEach(() => { jest.clearAllMocks() })

it('expands for the first file, shows measured progress and keeps one tile through saving and Realtime', async () => {
  let finish!: (result: object) => void
  let saved!: (result: object) => void
  mockUpload.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  mockSave.mockReturnValueOnce(new Promise(resolve => { saved = resolve }))
  render(<Widget />)
  expect(screen.queryByRole('progressbar')).toBeNull()
  pick(photo)
  expect(screen.getByRole('button', { name: 'Collapse details' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Attach file' })).toBeDisabled()
  expect(progress()).not.toHaveAttribute('aria-valuenow')
  act(() => report(42))
  expect(progress()).toHaveAttribute('aria-valuenow', '42')
  expect(progress()).toHaveTextContent('42%')
  expect(progress().querySelector('circle[stroke-dashoffset]')).toHaveAttribute('stroke-dashoffset', '58')
  await act(async () => finish({ data: { path: 'photo.png' } }))
  expect(progress()).toHaveAttribute('aria-valuetext', 'Saving…')
  const asset = { ...mockSave.mock.calls[0][0], id: 'new' }
  act(() => insert({ eventType: 'INSERT', new: asset }))
  expect(screen.getByText('Files (1)')).toBeVisible()
  await act(async () => saved({ asset }))
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.getAllByRole('img', { name: photo.name })).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Attach file' })).toBeEnabled()
})

it('skips oversized files and advances the queue after an error without leaving pending items', async () => {
  let fail!: (result: object) => void
  mockUpload.mockReturnValueOnce(new Promise(resolve => { fail = resolve })).mockResolvedValueOnce({ data: { path: 'notes.txt' } })
  mockSave.mockResolvedValueOnce({ error: 'Not saved' })
  render(<Widget />)
  pick(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.pdf'))
  expect(mockUpload).not.toHaveBeenCalled()
  expect(screen.queryByRole('progressbar')).toBeNull()
  pick(photo, notes)
  expect(screen.getByRole('progressbar', { name: /notes.txt/ })).toHaveAttribute('aria-valuetext', 'Queued')
  await act(async () => fail({ error: 'Network error' }))
  expect(mockUpload).toHaveBeenCalledTimes(2)
  expect(mockToast.mock.calls.map(([message]) => message.title)).toEqual(['File too large', 'Upload failed', 'Could not save attachment'])
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.getByRole('button', { name: 'Attach file' })).toBeEnabled()
})

it('does not show a previous robot’s upload or late receipt in a different conversation', async () => {
  let saved!: (result: object) => void
  mockUpload.mockResolvedValueOnce({ data: { path: 'photo.png' } })
  mockSave.mockReturnValueOnce(new Promise(resolve => { saved = resolve }))
  const { rerender } = render(<Widget />)
  await act(async () => { pick(photo) })
  expect(progress()).toBeVisible()
  rerender(<Widget instanceId="other" />)
  await act(async () => saved({ asset: { ...mockSave.mock.calls[0][0], id: 'old' } }))
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByText(/Files/)).toBeNull()
})