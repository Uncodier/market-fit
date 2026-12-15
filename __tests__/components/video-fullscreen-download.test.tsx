import { fireEvent, render, screen } from '@testing-library/react'
import { VideoFullscreenViewer } from '@/app/components/simple-messages-view/components/VideoFullscreenViewer'

// Saving an already viewable video does not require workspace write permission.
jest.mock('@/app/context/PermissionContext', () => ({
  useOptionalPermissions: () => ({ can: () => false }),
}))

const gateway = 'https://db.makinari.com'
const former = 'https://former-project.supabase.co'
const path = '/storage/v1/object/sign/media/folder/my%20clip.mp4'
const signed = `${former}${path}?cacheNonce=v+2&token=opaque%2bA%2FB%3d`

beforeEach(() => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: gateway,
    NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN: former,
  })
  jest.clearAllMocks()
})
afterEach(() => jest.restoreAllMocks())

it.each([
  ['inline', signed],
  ['mixed-case hostname', signed.replace('former-project', 'FORMER-Project')],
  ['already marked for download', `${signed}&download=my%20video.mp4`],
])('offers the selected signed video unchanged for native saving (%s)', (_, url) => {
  const publicPath = '/storage/v1/object/public/media/public.mp4'
  const props = { onClose: jest.fn(), videos: [former + publicPath, { url }] }
  const view = render(<VideoFullscreenViewer isOpen {...props} />)
  expect(screen.getByRole('button', { name: 'Download Video' })).toBeEnabled()
  expect(document.querySelector('video')).toHaveAttribute('src', `/api/assets/proxy?url=${encodeURIComponent(gateway + publicPath)}`)

  fireEvent.click(screen.getByRole('button', { name: 'Next video' }))
  const link = screen.getByRole<HTMLAnchorElement>('link', { name: /open video to save/i })
  expect(document.querySelector('video')).toHaveAttribute('src', url)
  expect(link).toHaveAttribute('href', url)
  expect(link).toHaveAttribute('target', '_blank')
  expect(link.relList.contains('noreferrer')).toBe(true)
  expect(link.relList.contains('noopener')).toBe(true)
  expect(screen.queryByRole('button', { name: 'Download Video' })).not.toBeInTheDocument()
  expect(fireEvent.click(link)).toBe(true) // Browser default action wasn't cancelled.
  expect(global.fetch).not.toHaveBeenCalled()
  view.rerender(<VideoFullscreenViewer isOpen={false} {...props} />)
  view.rerender(<VideoFullscreenViewer isOpen {...props} />)
  expect(screen.getByRole('button', { name: 'Download Video' })).toBeEnabled()
})

it.each([
  `https://other-project.supabase.co${path}?token=x`,
  `${former}.example.test${path}?token=x`,
  `https://user@former-project.supabase.co${path}?token=x`, `${former}:9443${path}?token=x`,
  `${former}/auth/v1/user?token=x`, `${former}${path}`, `${former}${path}?token=`,
  `${former}/storage/v1/object/sign/media?token=x`,
  `${former}/storage/v1/object/sign/media/../../../../auth?token=x`,
])('does not turn other targets into navigable links: %s', url => {
  render(<VideoFullscreenViewer isOpen onClose={jest.fn()} videos={[url]} />)
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

it('does not offer the link without the configured migration origin', () => {
  delete process.env.NEXT_PUBLIC_SUPABASE_LEGACY_STORAGE_ORIGIN
  render(<VideoFullscreenViewer isOpen onClose={jest.fn()} videos={[signed]} />)
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})