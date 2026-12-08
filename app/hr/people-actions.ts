'use server'

import { z } from 'zod'
import { hasPeopleDemoCookie } from './live-request'
import { createClient } from '@/lib/supabase/server'
import { branchRow, capacitySchema, change, directoryRow, type DirectoryRow, enrollment, name, orgDirectoryRow, orgFilters, pageSize, paging, rosterRow, scopeSchema, state, text, uuid } from './people-contract'

async function authorized(context: unknown) {
  const { site, actor } = scopeSchema.parse(context)
  if (await hasPeopleDemoCookie()) throw new Error('Access unavailable')
  const db = await createClient(true)
  const auth = await db.auth.getUser()
  if (auth.error || auth.data.user?.id !== actor) throw new Error('Access unavailable')
  const admin = await db.rpc('attendance_is_admin', { p_site_id:site })
  if (admin.error || admin.data !== true) throw new Error('Access unavailable')
  return { db, site, actor }
}
function value(r: { data: unknown; error: unknown }) {
  if (r.error) throw new Error('Request unavailable')
  return r.data
}

export async function readDirectory(context: unknown, query: unknown, start: unknown) {
  const { db,site } = await authorized(context)
  const rows = directoryRow.array().parse(value(await db.rpc('attendance_directory', { p_site_id:site, p_search:text.parse(query), p_offset:paging.parse(start), p_limit:pageSize+1 })))
  return directoryPage(db,site,rows)
}

export async function readOrgDirectory(context: unknown, filters: unknown, start: unknown) {
  const { db, site } = await authorized(context)
  const { search, department, status } = orgFilters.parse(filters)
  const rows = orgDirectoryRow.array().parse(value(await db.rpc('attendance_org_directory', {
    p_site_id: site, p_search: search, p_department: department, p_status: status,
    p_offset: paging.parse(start), p_limit: pageSize + 1,
  })))
  return directoryPage(db,site,rows)
}

export async function readOrgDepartments(context: unknown) {
  const { db, site } = await authorized(context)
  return name.array().parse(value(await db.rpc('attendance_org_departments', { p_site_id: site })))
}

async function directoryPage<Row extends DirectoryRow>(db: Awaited<ReturnType<typeof createClient>>, site: string, rows: Row[]) {
  const employees = rows.slice(0,pageSize)
  const ids = [...new Set(employees.flatMap(e => e.manager_id ? [e.manager_id] : []))]
  const managers = ids.length ? z.array(z.object({ id:uuid, display_name:z.string() })).parse(value(await db.from('attendance_employees').select('id,display_name').eq('site_id',site).eq('employment_active',true).in('id',ids))) : []
  const assignments = employees.length ? z.array(z.object({ employee_id:uuid, location_id:uuid })).parse(value(await db.from('attendance_employee_locations').select('employee_id,location_id').eq('site_id',site).in('employee_id',employees.map(e=>e.id)))) : []
  return { employees, managers, assignments, more:rows.length>pageSize }
}

export async function findManagers(context: unknown, query: unknown) {
  const { db,site } = await authorized(context)
  return z.array(z.object({ id:uuid,display_name:text,employee_number:text.nullable() })).parse(value(await db.rpc('attendance_directory',{ p_site_id:site,p_search:text.min(1).parse(query),p_offset:0,p_limit:20 })))
}

export async function readBranches(context: unknown) {
  const { db,site } = await authorized(context)
  return branchRow.array().parse(value(await db.from('locations').select('id,name').eq('site_id',site).eq('is_active',true).order('name').order('id').limit(500)))
}

export async function readEnrollments(context: unknown, filter: unknown, start: unknown) {
  const { db,site } = await authorized(context), offset = paging.parse(start)
  const rows = enrollment.array().parse(value(await db.from('attendance_employees')
    .select('id,display_name,enrollment_state,pending_reason,request_channel,employment_active,last_employment_day,requested_location_id,location_id,user_id')
    .eq('site_id',site).eq('enrollment_state',state.parse(filter)).order('created_at',{ ascending:false }).order('id').range(offset,offset+pageSize)))
  return { more:rows.length>pageSize, employees:rows.slice(0,pageSize).map(({ user_id,...row }) => ({ ...row, claimed:!!user_id })) }
}

export async function readCapacity(context: unknown) {
  const { db,site,actor } = await authorized(context)
  const capacity = capacitySchema.parse(value(await db.rpc('attendance_capacity_summary',{ p_site_id:site })))
  const billingOwner = z.object({ user_id:uuid }).parse(value(await db.from('sites').select('user_id').eq('id',site).single())).user_id === actor
  return { ...capacity,billingOwner }
}

export async function changeEmployee(context: unknown, input: unknown) {
  const v = change.parse(input), { db,site } = await authorized(context)
  // Employee-only RPCs derive the site themselves. Also bind the employee to the open workspace.
  if ('employee' in v) z.object({id:z.literal(v.employee)}).parse(value(await db.from('attendance_employees').select('id').eq('site_id',site).eq('id',v.employee).single()))
  switch (v.kind) {
    case 'terminate': {
      const result = await db.rpc('attendance_terminate_employment',{p_employee_id:v.employee,p_last_day:v.lastDay,p_reason:v.reason})
      if (result.error?.message === 'Last employment day conflicts with closed payroll') return 'closed_payroll_conflict' as const
      z.literal(v.employee).parse(value(result)); break
    }
    case 'directory': value(await db.rpc('attendance_update_directory',{ p_employee_id:v.employee,p_display_name:v.name,p_employee_number:v.number,p_job_title:v.title,p_department:v.department })); break
    case 'manager': value(await db.rpc('attendance_set_manager',{ p_employee_id:v.employee,p_manager_id:v.manager,p_effective_date:v.date,p_reason:v.reason })); break
    case 'decision': value(await db.rpc('attendance_decide_enrollment',{ p_employee_id:v.employee,p_decision:v.decision,p_location_id:v.branch,p_reason:v.reason })); break
    case 'branch': value(await db.rpc(v.add?'attendance_assign_location':'attendance_remove_location',{ p_employee_id:v.employee,p_location_id:v.branch })); break
    case 'domain': value(await db.rpc('attendance_set_domain_rule',{ p_site_id:site,p_domain:v.domain,p_location_id:v.branch,p_enabled:v.enabled })); break
    case 'capacity': value(await db.rpc('attendance_set_capacity',{ p_site_id:site,p_additional:v.additional })); break
  }
}

async function checkRoster(context: unknown, input: unknown, confirm: boolean) {
  const rows = z.array(rosterRow).min(1).max(50).parse(input)
  const {db,site} = await authorized(context)
  const result = value(await db.rpc('attendance_hr_roster',{p_site_id:site,p_rows:rows,p_confirm:confirm}))
  return z.array(z.enum(['new','created','existing','pending','conflict','missing_email','invalid_branch'])).length(rows.length).parse(result)
}

export async function preflightRoster(context: unknown,input: unknown) {
  return checkRoster(context,input,false)
}

export async function importRoster(context: unknown,input: unknown) {
  return checkRoster(context,input,true)
}

export async function provisionEmployee(context: unknown, input: unknown) {
  const row = rosterRow.extend({ enableAttendance:z.boolean() }).strict().parse(input)
  if (row.enableAttendance && (!row.email || !row.branch)) throw new Error('Verified claim and branch required')
  const { db,site } = await authorized(context)
  return uuid.parse(value(await db.rpc('attendance_provision_employee',{ p_site_id:site,p_display_name:row.name,p_email:row.email,p_location_id:row.branch,p_enable_attendance:row.enableAttendance })))
}
