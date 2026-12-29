import { act, render, screen } from '@testing-library/react'
import Contracts from '@/app/contracts/loading'
import Contract from '@/app/contracts/[id]/loading'
import Library from '@/app/contracts/templates/loading'
import Template from '@/app/contracts/templates/[id]/loading'
import HR from '@/app/hr/loading'
import Employment from '@/app/hr/contracts/loading'
import EmploymentDetail from '@/app/hr/contracts/[id]/loading'
import Recruitment from '@/app/hr/recruitment/loading'
import Applications from '@/app/hr/applications/loading'
import Candidates from '@/app/hr/candidates/loading'
import Candidate from '@/app/hr/candidates/[id]/loading'
import Jobs from '@/app/hr/jobs/loading'
import Job from '@/app/hr/jobs/[id]/loading'
import Interviews from '@/app/hr/interviews/loading'
import Offers from '@/app/hr/offers/loading'
import { workspaceShellContent } from '@/app/workspace-preview/shell-content'

const routes = [
  ['/contracts', Contracts, 5], ['/contracts/id', Contract, 0],
  ['/contracts/templates', Library, 4], ['/contracts/templates/id', Template, 0],
  ['/hr', HR, 0], ['/hr/contracts', Employment, 7], ['/hr/contracts/id', EmploymentDetail, 0],
  ['/hr/recruitment', Recruitment, 4], ['/hr/applications', Applications, 0],
  ['/hr/candidates', Candidates, 5], ['/hr/candidates/id', Candidate, 0],
  ['/hr/jobs', Jobs, 5], ['/hr/jobs/id', Job, 4], ['/hr/interviews', Interviews, 6], ['/hr/offers', Offers, 7],
] as const

it.each(routes)('keeps the same accessible, text-free skeleton for %s from startup to route', async (path, Loading, columns) => {
  const view = render(<Loading/>)
  const status = screen.getByRole('status')
  expect(status).toHaveAttribute('aria-busy', 'true')
  expect(status).toHaveAccessibleName()
  expect(status.textContent).toBe('')
  expect(status.querySelectorAll('thead th')).toHaveLength(columns)
  expect(status.querySelector('.animate-pulse')).not.toBeNull()
  expect(screen.queryByRole('table')).toBeNull()
  const shape = view.container.innerHTML
  await act(async () => view.rerender(<>{workspaceShellContent(path, new URLSearchParams())}</>))
  expect(view.container.innerHTML).toBe(shape)
})

it.each([
  ['/contracts?view=board', '.w-80', 4], ['/contracts/templates?kind=clause', 'thead th', 3],
  ['/contracts/new', '.h-96', 1], ['/hr/applications', '.w-72', 4],
  ['/hr/offers?pending=hire', 'table', 0], ['/attendance', 'thead th', 6], ['/attendance?view=shifts', 'thead th', 3],
] as const)('uses the requested layout on %s', async (url, selector, count) => {
  const [path, query] = url.split('?')
  await act(async () => { render(<>{workspaceShellContent(path, new URLSearchParams(query))}</>) })
  expect(screen.getByRole('status').querySelectorAll(selector)).toHaveLength(count)
})