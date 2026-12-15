import React from "react"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { useRouter } from "next/navigation"
import { getContentById, type ContentItem } from "@/app/content/actions"
import TeleprompterPage from "@/app/teleprompter/[id]/page"

jest.mock("@/app/content/actions", () => ({ getContentById: jest.fn() }))
jest.mock("@/app/assets/actions", () => ({ createAsset: jest.fn(), uploadAssetFile: jest.fn() }))

afterEach(() => jest.restoreAllMocks())

it.each([['video', 'Video + Audio'], ['podcast', 'Audio']])('opens a %s script with %s selected and allows switching recording modes', async (type, mode) => {
  const id = 'script'
  jest.spyOn(React, 'use').mockReturnValue({ id })
  jest.mocked(useRouter).mockReturnValue({ push: jest.fn() } as unknown as ReturnType<typeof useRouter>)
  jest.mocked(getContentById).mockResolvedValue({ error: null, content: { id, title: 'Script title', type, text: '<p>Hello world.</p>' } as ContentItem })
  render(<TeleprompterPage params={Promise.resolve({ id })} />)
  const selector = await screen.findByRole('group', { name: 'Recording mode' })
  const options = within(selector)
  for (const name of ['Teleprompter settings', 'Toggle controls', 'Restart from beginning', 'Decrease font size', 'Increase font size', 'Decrease scroll speed', 'Increase scroll speed']) {
    expect(screen.getByRole('button', { name })).toHaveClass('h-12', 'w-12', 'md:h-8', 'md:w-8', 'aspect-square', 'shrink-0', 'rounded-full')
  }
  expect(options.getAllByRole('button')).toHaveLength(1)
  fireEvent.click(options.getByRole('button', { name: mode, pressed: true }))
  expect(options.getAllByRole('button')).toHaveLength(3)
  const timeLine = screen.getByRole('progressbar', { name: 'Reading time' })
  expect(timeLine).toHaveAttribute('aria-valuenow', '0')
  expect(timeLine).toHaveAttribute('aria-valuemax', '2')
  for (const name of ['Video', 'Audio', 'Video + Audio']) {
    const tab = options.getByRole('button', { name })
    expect(tab.querySelectorAll('svg')).toHaveLength(1)
    fireEvent.click(tab)
    expect(options.getByRole('button', { pressed: true })).toHaveAccessibleName(name)
    expect(screen.getByRole('button', { name: `Record ${name.toLowerCase()}` })).toBeEnabled()
  }
  fireEvent.keyDown(options.getByRole('button', { pressed: true }), { key: 'Escape', code: 'Escape' })
  expect(options.getAllByRole('button')).toHaveLength(1)
  expect(options.getByRole('button')).toHaveAccessibleName('Video + Audio')
  expect(jest.mocked(useRouter)().push).not.toHaveBeenCalled()
  expect(screen.getByRole('region', { name: 'Script' })).toHaveTextContent('Hello world.')
  expect(screen.getByRole('button', { name: 'Edit script' })).toHaveClass('ring-1', 'ring-white/25')
  expect(screen.getByRole('button', { name: 'Play' }).closest('.btn-primary-well')).toHaveClass('btn-tint-whatsapp')
  fireEvent.keyDown(window, { code: 'Space' })
  expect(screen.getByRole('button', { name: 'Pause' }).closest('.btn-primary-well')).toHaveClass('btn-tint-red')
  fireEvent.keyDown(window, { code: 'Space' })
  expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled()
})