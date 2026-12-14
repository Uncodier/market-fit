import '@testing-library/jest-dom'
import { act, render, screen } from '@testing-library/react'
import { CanvasResultPreview } from '@/app/components/agents/imprenta-panel/canvas-result-preview'

const mockApi = { getCanvas: jest.fn() }
jest.mock('@/lib/canvas/transport/use-canvas-transport', () => ({ useCanvasTransport: () => mockApi }))
const mockFrame = jest.fn(({mode}: {mode: string}) => <span>{mode}</span>)
jest.mock('@/app/components/canvas/CanvasFrame', () => ({ CanvasFrame: (props: {mode: string}) => mockFrame(props) }))
const id = '00000000-0000-4000-8000-000000000005'

test('previews the generated revision, not the latest, in the isolated renderer', async () => {
  mockApi.getCanvas.mockResolvedValueOnce({title:'Launch', html:'<h1>Launch</h1>', archived_at:null})
  render(<CanvasResultPreview id={id} version={3}/>)
  expect(await screen.findByText('Launch · v3')).toBeVisible()
  expect(screen.getByText('preview')).toBeVisible()
  const frame = mockFrame.mock.lastCall![0]
  expect(frame).not.toHaveProperty('canvasId'); expect(frame).not.toHaveProperty('version')
  expect(mockApi.getCanvas).toHaveBeenCalledWith(id,3,expect.any(AbortSignal))
})

test('retires pending reads and does not substitute an archived result', async () => {
  let finish!: (value: unknown) => void
  mockApi.getCanvas.mockReturnValueOnce(new Promise(resolve => { finish=resolve }))
    .mockResolvedValueOnce({archived_at:'today',title:'Archived'})
  const view = render(<CanvasResultPreview key={2} id={id} version={2}/>)
  const signal = mockApi.getCanvas.mock.lastCall![2]
  view.rerender(<CanvasResultPreview key={3} id={id} version={3}/>)
  expect(signal.aborted).toBe(true)
  await act(async () => finish({title:'Old',html:'<p>Old</p>'}))
  expect(await screen.findByText('Canvas preview unavailable.')).toBeVisible()
  expect(screen.queryByText(/Old|Archived/)).toBeNull()
})