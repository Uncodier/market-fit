import { useRef, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { TextDecoder, TextEncoder } from 'node:util'
import { toast } from 'sonner'
import { DraftTextAttachment } from '@/app/components/simple-messages-view/components/DraftTextAttachment'

jest.mock('sonner', () => ({ toast: { error: jest.fn() } }))

function Draft() {
  const textareaRef = useRef<HTMLTextAreaElement>(null), [draft, setDraft] = useState('Question')
  return <><textarea ref={textareaRef} maxLength={16000} value={draft} onChange={e => setDraft(e.target.value)} />
    <DraftTextAttachment textareaRef={textareaRef} onDraft={setDraft} disabled={false} /></>
}
const select = (name: string, size: number, arrayBuffer: () => Promise<Uint8Array>) =>
  fireEvent.change(screen.getByLabelText('Add a text file to your draft', { selector: 'input' }), { target: { files: [{ name, size, arrayBuffer }] } })

beforeAll(() => { Object.assign(globalThis, { TextDecoder }) })
beforeEach(() => jest.clearAllMocks())

test('reads a small text attachment into the current editable draft without uploading or sending it', async () => {
  render(<Draft />)
  let resolve!: (bytes: Uint8Array) => void
  select('notes.md', 20, () => new Promise(done => { resolve = done }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Keep this edit' } })
  await act(async () => resolve(new TextEncoder().encode('Read my notes.')))
  expect(screen.getByRole('textbox')).toHaveValue('Keep this edit\n\nFile: notes.md\nRead my notes.')
  expect(fetch).not.toHaveBeenCalled()
})

test('rejects unsupported, oversized and unreadable files without publishing or modifying the draft', async () => {
  render(<Draft />)
  const read = jest.fn().mockResolvedValue(new Uint8Array([255]))
  select('image.png', 1, read); select('large.txt', 64001, read); expect(read).not.toHaveBeenCalled()
  await act(async () => { select('invalid.txt', 1, read) })
  await act(async () => { select('long.md', 16000, async () => new Uint8Array(16000).fill(65)) })
  expect(toast.error).toHaveBeenCalledTimes(4)
  expect(screen.getByRole('textbox')).toHaveValue('Question'); expect(fetch).not.toHaveBeenCalled()
})