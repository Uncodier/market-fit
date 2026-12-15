import { useRef, useState } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { toast } from 'sonner'
import { DictationButton } from '@/app/components/ui/dictation-button'
import { ImprentaAutoResizeTextarea } from '@/app/components/agents/imprenta-auto-resize-textarea'

jest.mock('sonner', () => ({ toast: { error: jest.fn() } }))

const recognition = { start: jest.fn(), stop: jest.fn(), abort: jest.fn(), onstart: jest.fn(), onend: jest.fn(), onresult: jest.fn(), onerror: jest.fn() }
const browser = window as Window & { webkitSpeechRecognition?: jest.Mock }
const dictate = () => fireEvent.click(screen.getByRole('button', { name: 'Dictate a request' }))
const speak = (text: string, isFinal = true) => act(() => recognition.onresult({ resultIndex: 0, results: [{ isFinal, 0: { transcript: text } }] }))
beforeEach(() => { browser.webkitSpeechRecognition = jest.fn(() => recognition) })
afterEach(() => { delete browser.webkitSpeechRecognition; jest.clearAllMocks() })

function Controlled({ submit }: { submit: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState('Create today')
  return <form onSubmit={submit}><textarea ref={ref} value={draft} onChange={e => setDraft(e.target.value)} />
    <DictationButton textareaRef={ref} /><output>{draft}</output></form>
}

it('inserts speech into the editable draft without submitting and stops on request', () => {
  const submit = jest.fn()
  render(<Controlled submit={submit} />)
  const input = screen.getByRole('textbox') as HTMLTextAreaElement
  input.setSelectionRange(6, 6)
  dictate()
  act(() => recognition.onstart())
  expect(screen.getByText('Listening…')).toBeVisible()
  speak('a campaign')
  expect(input).toHaveValue('Create today')
  fireEvent.click(screen.getByRole('button', { name: 'Stop dictation' }))
  expect(recognition.stop).toHaveBeenCalled()
  expect(screen.getByText('Finishing dictation…')).toBeVisible()
  act(() => recognition.onend())
  expect(screen.getByText('Create a campaign today', { selector: 'output' })).toBeInTheDocument()
  expect(screen.queryByText('Listening…')).not.toBeInTheDocument()
  expect(submit).not.toHaveBeenCalled()
})

it('uses the normal card draft/save events and ignores late results after blur', () => {
  const draft = jest.fn(), save = jest.fn()
  render(<ImprentaAutoResizeTextarea dictation={{ scope: 'card', disabled: false }}
    onInput={e => draft(e.currentTarget.value)} onBlur={e => save(e.currentTarget.value)} />)
  dictate(); speak('Draw a lighthouse')
  expect(draft).not.toHaveBeenCalled()
  act(() => recognition.onend())
  expect(draft).toHaveBeenCalledWith('Draw a lighthouse')
  dictate(); speak('cancelled')
  fireEvent.blur(screen.getByRole('textbox'), { relatedTarget: document.body })
  expect(save).toHaveBeenCalledWith('Draw a lighthouse')
  speak('late')
  act(() => recognition.onend())
  expect(draft).toHaveBeenCalledTimes(1)
  expect(recognition.abort).toHaveBeenCalled()
})

it.each(['natural end', 'no-speech'])('keeps the latest interim transcript after %s without duplicating or sending it', reason => {
  const submit = jest.fn()
  render(<Controlled submit={submit} />)
  const input = screen.getByRole('textbox') as HTMLTextAreaElement
  input.setSelectionRange(6, 6)
  dictate()
  expect(recognition).toHaveProperty('interimResults', true)
  fireEvent.blur(input, { relatedTarget: null })
  speak('a camp', false); speak('a campaign', false)
  expect(input).toHaveValue('Create today')
  fireEvent.blur(input, { relatedTarget: screen.getByRole('button', { name: 'Stop dictation' }) })
  act(() => recognition.onresult({ resultIndex: 0, results: [] }))
  if (reason === 'no-speech') act(() => recognition.onerror({ error: 'no-speech' }))
  act(() => recognition.onend())
  expect(input).toHaveValue('Create a campaign today')
  expect(submit).not.toHaveBeenCalled()
})

it('explains an empty session and leaves the draft intact for retry', () => {
  render(<Controlled submit={jest.fn()} />)
  dictate(); act(() => recognition.onend())
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('No speech was recognized'))
  expect(screen.getByRole('textbox')).toHaveValue('Create today')
  dictate(); expect(recognition.start).toHaveBeenCalledTimes(2)
})

it('keeps typing available when speech recognition is unavailable or permission is denied', () => {
  render(<Controlled submit={jest.fn()} />)
  dictate(); act(() => recognition.onerror({ error: 'not-allowed' }))
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('microphone access'))
  delete browser.webkitSpeechRecognition
  dictate()
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('not supported'))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Typed instead' } })
  expect(screen.getByText('Typed instead', { selector: 'output' })).toBeInTheDocument()
})