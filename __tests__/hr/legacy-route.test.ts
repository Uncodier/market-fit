import { redirect } from 'next/navigation'
import HrPage from '@/app/hr/page'

jest.mock('next/navigation', () => ({ redirect: jest.fn() }))

it.each([
  [undefined, '/organization-chart?tab=pending'],
  ['true', '/organization-chart?tab=pending&artifact=true'],
] as const)('redirects old HR links to Employees (artifact=%s)', async (artifact, target) => {
  await HrPage({ searchParams: Promise.resolve({ artifact }) })
  expect(redirect).toHaveBeenLastCalledWith(target)
})