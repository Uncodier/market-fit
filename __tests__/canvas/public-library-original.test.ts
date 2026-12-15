/** @jest-environment node */
import { publicLibraryOriginal } from '@/lib/canvas/media/public-library-original'
import { maxCanvasImageBytes, maxCanvasVideoBytes as maxLibraryVideoBytes } from '@/lib/canvas/source-formats'

const host = 'db.makinari.com'
const path = '/storage/v1/object/public/assets/clip.mp4'
const root = `https://${host}/storage/v1/object/public/`

it.each([
  ['assets/clip.mp4', 'video/mp4', 1],
  ['generative_videos/site/tour%20one.M4V', 'video/mp4', maxLibraryVideoBytes],
  ['assets/film.webm', 'VIDEO/WEBM; codecs="vp9"', null],
  ['assets/clip.mp4', 'video', null], ['generative_videos/clip.webm', 'video', 10],
  ['generative_images/site/cover.JPEG', 'image', null], ['assets/still.png', 'image/png', maxCanvasImageBytes],
  ['generative_images/card.webp', 'IMAGE/WEBP', 128], ['assets/photo.jpg', 'image/jpeg', 1],
] as const)('accepts the stored %s with compatible type %s and size %s', (key, type, size) => {
  expect(publicLibraryOriginal(root + key, type, size)?.url).toBe(root + key)
})

it('allows the configured HTTPS Supabase project, not another project', () => {
  const original = process.env.NEXT_PUBLIC_SUPABASE_URL
  try {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://workspace-test.supabase.co'
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL + path
    expect(publicLibraryOriginal(url, 'video/mp4', 23)?.url).toBe(url)
    expect(publicLibraryOriginal('https://other-test.supabase.co' + path, 'video/mp4', 23)).toBeNull()
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
    else process.env.NEXT_PUBLIC_SUPABASE_URL = original
  }
})

it.each([
  `${host}${path}`, path, `http://${host}${path}`, `https://${host}.outside.test${path}`,
  `https://user:pass@${host}${path}`, `https://@${host}${path}`, `https://${host}:443${path}`, `https://${host}:8443${path}`,
  `https://${host}/redirect${path}`, `https://${host}${path.replace('/public/', '/sign/')}`,
  root + 'canvas-sources/clip.mp4', root + '%61ssets/clip.mp4', root + 'assets/clip.mp4?download', root + 'assets/clip.mp4#',
  root + 'assets/../assets/clip.mp4', root + 'assets/%2e%2e/clip.mp4', root + 'assets/nested%2Fclip.mp4',
  root + 'assets/nested%255Cclip.mp4', root + 'assets/nested\\clip.mp4', root + 'assets//clip.mp4',
  root + 'assets/clip%2emp4', root + 'assets/clip%00.mp4', root + 'assets/clip.mp4\n', null, {},
])('rejects a noncanonical or unapproved locator: %p', url => {
  expect(publicLibraryOriginal(url, 'video', null)).toBeNull()
})

it.each([
  ['clip.mov', 'video'], ['clip.mov', 'video/mp4'], ['clip.m4v', 'video/quicktime'], ['clip.mp4', 'image/png'],
  ['clip.mp4', 'video/webm'], ['clip.webm', 'video/mp4'], ['clip.mp4', 'application/octet-stream'],
  ['clip.mp4', 'video/*'], ['clip.mp4', null], ['cover.png', 'video'], ['clip.avi', 'video'],
  ['cover.svg','image'], ['cover.gif','image/gif'], ['cover.avif','image'], ['cover.png','image/webp'], ['cover.webp','image/*'],
])('rejects incompatible or unsupported %s with type %s', (name, type) => {
  expect(publicLibraryOriginal(root + 'assets/' + name, type, 42)).toBeNull()
})

it('enforces a 16 MiB metadata cap and accepts only null as an unknown size', () => {
  expect(maxLibraryVideoBytes).toBe(16 * 1048576)
  for (const size of [maxLibraryVideoBytes + 1, 0, -1, 0.5, NaN, Infinity, undefined, '20', {}]) {
    expect(publicLibraryOriginal(root + 'assets/clip.mp4', 'video/mp4', size)).toBeNull()
  }
  expect(publicLibraryOriginal(root + 'assets/still.png', 'image', maxCanvasImageBytes + 1)).toBeNull()
})