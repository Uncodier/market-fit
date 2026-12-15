import { fireEvent, render, screen } from '@testing-library/react'
import { CloudFilesViewer } from '@/app/robots/cloud-files-viewer'

jest.mock('@/app/components/simple-messages-view/components/ZipViewer', () => ({
  ZipViewer: ({ url, folderNavigation }: { url: string; folderNavigation: (tree: React.ReactNode) => React.ReactNode }) => (
    <div><nav>{folderNavigation(<span data-testid="file-tree">{url}.html</span>)}</nav><div data-testid="preview">{url}</div></div>
  ),
}))

it('selects folders in the same viewer and deduplicates the main archive', () => {
  const onFileSelect = jest.fn()
  const files = [{ url: 'first', title: 'Animation' }, { url: 'second', title: 'Video' }]
  const view = render(<CloudFilesViewer url="first" files={files} onFileSelect={onFileSelect} />)
  expect(screen.getAllByRole('button')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'Video' }))
  expect(screen.getByTestId('preview')).toHaveTextContent('second')
  expect(screen.getByRole('button', { name: 'Video' }).parentElement).toContainElement(screen.getByTestId('file-tree'))
  fireEvent.click(screen.getByRole('button', { name: 'Video' }))
  expect(screen.queryByTestId('file-tree')).not.toBeInTheDocument()
  expect(onFileSelect).toHaveBeenCalledWith('')
  view.rerender(<CloudFilesViewer url="first" files={[files[0]]} />)
  expect(screen.getByTestId('preview')).toHaveTextContent('first')
})

it('expands saved versions directly under the file and opens the selected revision', () => {
  const base = '/api/robots/instance/11111111-1111-1111-1111-111111111111/cloud-files/22222222-2222-2222-2222-222222222222'
  const revision = (version: number) => `${base}?version=${version}&format=zip`
  const files = [3, 1, 3].map(version => ({ url: revision(version), name: 'animation.html' }))
  render(<CloudFilesViewer url={revision(3)} files={files} />)
  const folder = screen.getByRole('button', { name: 'Versions of animation.html' })
  expect(screen.queryByText('Delivery 1')).toBeNull()
  expect(screen.queryByTestId('file-tree')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Delivery 2' })).toBeNull()
  expect(screen.getAllByRole('button', { name: /^Version \d/ }).map(row => row.textContent))
    .toEqual(['Version 3 (latest)', 'Version 1'])
  fireEvent.click(screen.getByRole('button', { name: 'Version 1' }))
  expect(screen.getByTestId('preview')).toHaveTextContent(revision(1))
  expect(screen.getByRole('button', { name: 'Version 1' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(folder)
  expect(screen.queryByRole('group', { name: 'Saved versions' })).toBeNull()
  fireEvent.click(folder)
  expect(screen.getByRole('button', { name: 'Version 1' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(screen.getByRole('button', { name: 'animation.html' }))
  expect(screen.getByTestId('preview')).toHaveTextContent(revision(3))
})
