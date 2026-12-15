'use server'

import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { hasPeopleDemoCookie } from '@/app/hr/live-request'
import { orgDirectoryRow, paging, scopeSchema, uuid } from '@/app/hr/people-contract'
import { action, instant, zone } from '@/app/attendance/clock-contract'
import { setup } from '@/lib/payroll/contracts'
import { earning, earningInput } from '@/lib/payroll/earnings'

async function request(context: unknown, employee: unknown, rpc: string, extra = {}) {
  const { site, actor } = scopeSchema.parse(context)
  const employeeId = uuid.parse(employee)
  if (await hasPeopleDemoCookie()) throw new Error('Employee data unavailable')
  const db = await createClient(true)
  const { data: auth, error: authError } = await db.auth.getUser()
  if (authError || auth.user?.id !== actor || auth.user.is_anonymous) throw new Error('Employee data unavailable')
  const { data, error } = await db.rpc(rpc, { p_site: site, p_employee: employeeId, ...extra })
  if (error) throw new Error('Employee data unavailable')
  return data
}

export async function readEmployeeProfile(context: unknown, employee: unknown) {
  return orgDirectoryRow.extend({ manager_name: z.string().nullable(), branch_name: z.string().nullable() }).nullable()
    .parse(await request(context, employee, 'attendance_employee_profile'))
}

export async function readEmployeeAttendance(context: unknown, employee: unknown, offset: unknown) {
  return z.object({ id: uuid, action, recordedAt: instant, timeZone: zone, branch: z.string().nullable() }).array().max(21)
    .parse(await request(context, employee, 'attendance_employee_punches', {
      p_offset: paging.parse(offset),
    }))
}

export async function readEmployeePayroll(context: unknown, employee: unknown) {
  return setup.parse(await request(context, employee, 'payroll_employee_setup'))
}

export async function readEmployeeEarnings(context: unknown, employee: unknown, offset: unknown) {
  return earning.array().max(26).parse(await request(context, employee, 'payroll_employee_earnings', {
    p_offset: z.number().int().min(0).max(1000000).parse(offset),
  }))
}

export async function addEmployeeEarning(context: unknown, employee: unknown, input: unknown) {
  const value = earningInput.parse(input)
  return uuid.parse(await request(context, employee, 'payroll_add_earning', { p_request:value.request,
    p_kind:value.kind, p_day:value.day, p_amount:value.amount, p_description:value.description }))
}