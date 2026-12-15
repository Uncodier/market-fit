import type { WorkforceDemo } from '@/lib/demo-data/workforce'
import type { OrgFilters, Scope } from './people-contract'
import type { readEnrollments, readOrgDirectory } from './people-actions'

// A preview has fixture data instead of a scope suitable for a server action.
export type PeopleSource = { demo: WorkforceDemo; scope?: never } | { scope: Scope; demo?: never }

export function demoDirectory(demo: WorkforceDemo, filters: OrgFilters): Awaited<ReturnType<typeof readOrgDirectory>> {
  const search = filters.search.trim().toLowerCase()
  const employees = demo.employees.filter(e =>
    (filters.status === 'all' || e.active === (filters.status === 'active')) &&
    (!filters.department || e.department === filters.department) &&
    [e.name, e.number, e.department, e.title].join(' ').toLowerCase().includes(search)
  ).map(e => ({ id: e.id, display_name: e.name, employment_active: e.active, manager_id: e.managerId,
    department: e.department, job_title: e.title, location_id: e.branchId, employee_number: e.number, needs_reassignment: false }))
  return { employees, managers: demo.employees.filter(e => e.active).map(e => ({ id:e.id, display_name:e.name })), assignments: [], more: false }
}

export function demoEnrollments(demo: WorkforceDemo, filter: string): Awaited<ReturnType<typeof readEnrollments>> {
  type Employee = Awaited<ReturnType<typeof readEnrollments>>['employees'][number]
  const employees: Employee[] = demo.employees.map(e => ({ id:e.id, display_name:e.name, employment_active:e.active,
    enrollment_state:e.active ? 'active' : 'deactivated', claimed:true, location_id:e.branchId, requested_location_id:null,
    request_channel:null, last_employment_day:e.active ? null : demo.closedEnd, pending_reason:null }))
  // An applicant is not yet employed and must not appear in the directory or on payroll.
  employees.push({ id:`${demo.siteId}:applicant`, display_name:'Sam Rivera', employment_active:false,
    enrollment_state:'pending', claimed:true, location_id:null, requested_location_id:demo.branches[0].id,
    request_channel:'web', last_employment_day:null, pending_reason:'review' })
  return { employees:employees.filter(e=>e.enrollment_state===filter), more:false }
}