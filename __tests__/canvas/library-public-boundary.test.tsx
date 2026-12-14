import { render, screen } from '@testing-library/react'
import { shouldUseWorkspaceProviders } from '@/app/config/routes'
import CanvasPage from '@/app/canvas/page'

// Exercise the real collection gate without any workspace providers. Do not
// add a test route, auth state, or a synthetic signed-in user to the app.
jest.mock('@/lib/supabase/client',()=>({createClient:jest.fn(()=>{throw Error('Unexpected workspace client')})}))

test.each(['/auth','/auth/login','/','/shop/fixture'])('%s has no workspace scope: even a mounted Canvas collection stays inert',path=>{
  window.history.replaceState(null,'',path)
  expect(shouldUseWorkspaceProviders(path)).toBe(false)
  jest.mocked(global.fetch).mockClear()
  render(<CanvasPage/>)
  expect(screen.getByRole('heading',{name:'Canvas unavailable'})).toBeInTheDocument()
  expect(screen.queryByRole('textbox',{name:'Search canvases'})).not.toBeInTheDocument()
  expect(screen.queryByRole('button',{name:'Search canvases'})).not.toBeInTheDocument()
  expect(screen.queryByRole('button',{name:'Assistant'})).not.toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()
})
