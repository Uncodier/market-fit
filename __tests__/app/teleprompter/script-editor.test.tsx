import React from "react"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { useRouter } from "next/navigation"
import StandalonePage from "@/app/teleprompter/page"
import ContentPage from "@/app/teleprompter/[id]/page"
import { getContentById, updateContent, type ContentItem } from "@/app/content/actions"

jest.mock("@/app/context/SiteContext", () => ({ useSite: () => ({ currentSite: { id: 'local' } }) }))
jest.mock("@/app/content/actions", () => ({ getContentById: jest.fn(), updateContent: jest.fn() }))
jest.mock("@/app/assets/actions", () => ({ createAsset: jest.fn(), uploadAssetFile: jest.fn() }))

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(useRouter).mockReturnValue({ push: jest.fn() } as unknown as ReturnType<typeof useRouter>)
})
afterEach(() => jest.restoreAllMocks())

it('opens direct access in a blank editor, accepts literal pasted text and keeps edits local', async () => {
  render(<StandalonePage />)
  const editor = within(screen.getByRole('dialog'))
  const field = editor.getByRole('textbox', { name: 'Script text' })
  expect(field).toHaveValue('')
  expect(editor.getByRole('button', { name: 'Use script' })).toBeDisabled()
  fireEvent.change(field, { target: { value: 'One <two>\nthree four five' } })
  expect(fireEvent.keyDown(field, { code: 'Space', key: ' ' })).toBe(true)
  fireEvent.click(editor.getByRole('button', { name: 'Use script' }))
  expect(screen.getByRole('region', { name: 'Script' }).textContent).toBe('One <two>\nthree four five')
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '4')
  fireEvent.click(screen.getByRole('button', { name: 'Play' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit script' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Discard me' } })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('region', { name: 'Script' })).toHaveTextContent('One <two>')
  expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled()
  expect(getContentById).not.toHaveBeenCalled()
  expect(updateContent).not.toHaveBeenCalled()
})

it('allows a session edit then explicit version-checked save without losing the draft on failure', async () => {
  const item = { id: 'script', title: 'Title', type: 'video', text: '<p>Original</p>', updated_at: 'v1' } as ContentItem
  jest.spyOn(React, 'use').mockReturnValue({ id: item.id })
  jest.mocked(getContentById).mockResolvedValue({ content: item, error: null })
  jest.mocked(updateContent).mockResolvedValueOnce({ error: 'Content changed' })
    .mockResolvedValueOnce({ content: { ...item, updated_at: 'v2', text: 'Edited' } })
  render(<ContentPage params={Promise.resolve({ id: item.id })} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Edit script' }))
  expect(screen.getByRole('textbox')).toHaveValue('Original')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Edited' } })
  fireEvent.click(screen.getByRole('button', { name: 'Use script' }))
  expect(updateContent).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Edit script' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save to content' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Content changed')
  expect(screen.getByRole('textbox')).toHaveValue('Edited')
  fireEvent.click(screen.getByRole('button', { name: 'Save to content' }))
  expect(await screen.findByRole('region', { name: 'Script' })).toHaveTextContent('Edited')
  expect(updateContent).toHaveBeenLastCalledWith({ contentId: item.id, title: item.title, text: 'Edited', expectedUpdatedAt: 'v1' })
})