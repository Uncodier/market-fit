import '@testing-library/jest-dom'
import { render, screen } from '@testing-library/react'
import { AssetUploadTile } from '@/app/components/canvas/editor/AssetUploadTile'
import { canvasAssetLabel } from '@/lib/canvas/asset-label'

it.each([
  ['image', 'https://storage.invalid/private/still.png?token=not-a-label', 'Image'],
  ['svg', '  //storage.invalid/a.svg  ', 'SVG'],
  ['video', 'blob:https://studio.invalid/123', 'Video'],
  ['audio', 'data:audio/wav;base64,AAAA', 'Audio'],
  ['font', '/private/My font.woff2', 'Font'],
  ['file', 'www.example.invalid/download', 'File'],
  ['file', '  ', 'File'],
  ['image', 'Portrait v2.1.png', 'Portrait v2.1.png'],
  ['file', 'Data: release notes', 'Data: release notes'],
  ['image', 'Take#2.png', 'Take#2.png'],
  ['video', 'Opening / Closing', 'Opening / Closing'],
] as const)('selects a display-only %s label for %s', (kind, name, expected) => {
  expect(canvasAssetLabel(name, kind)).toBe(expected)
})

it('uses the same typed upload caption, tooltip and progress label without showing the underlying locator', () => {
  const file = new File(['x'], 'data:video/mp4;base64,not-a-label', {type:'video/mp4'})
  const {container} = render(<AssetUploadTile file={file} state={{phase:'uploading',percent:30}}/>)
  expect(screen.getByText('Video')).toHaveAttribute('title', 'Video')
  expect(screen.getByRole('progressbar', {name:'Upload progress for Video'})).toHaveAttribute('aria-valuenow', '30')
  expect(container.innerHTML).not.toContain('not-a-label')
})