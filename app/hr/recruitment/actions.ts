'use server'

import { createClient } from '@/lib/supabase/server'
import { isScreenBlocked } from '@/lib/auth/screen-access'
import { parseWorkspaceScreenScope } from '@/lib/permissions/workspace-screen-scope'
import { contractTerms } from '@/lib/payroll/contracts'
import { z } from 'zod'
import { scopeSchema, uuid } from '../people-contract'
import { hasPeopleDemoCookie } from '../live-request'
import { candidateWorkspace, change, filters, member, pendingFilters, pendingPage, review, workspace } from './model'
import { recruitmentSummary, reportQuery } from './report'

async function call(context: unknown, rpc: string, params: Record<string,unknown>) {
  const { actor, site } = scopeSchema.parse(context)
  if (await hasPeopleDemoCookie()) throw new Error('Preview only')
  const db = await createClient(true)
  const auth = await db.auth.getUser()
  if (auth.error || auth.data.user?.id !== actor || auth.data.user.is_anonymous) throw new Error('Access unavailable')
  if (params.p_section === 'Analytics') {
    const access = await db.rpc('read_workspace_screen_scope', { p_site_id: site })
    const scope = parseWorkspaceScreenScope(access.data, actor, site)
    if (access.error || scope.status !== 'ready' || isScreenBlocked(scope.role, scope.blockedScreens, 'reportRecruitment')) {
      throw new Error('Recruitment report unavailable')
    }
  }
  // Each RPC independently checks current grants, branch restrictions and site state.
  const { data, error } = await db.rpc(rpc, { p_site:site, ...params })
  if (error) throw new Error('Recruitment unavailable')
  return data
}

export async function loadPendingReview(context:unknown,input:unknown) {
  const {pending,opening,search,page}=pendingFilters.parse(input)
  return pendingPage.parse(await call(context,'recruitment_pending_review',{
    p_pending:pending,p_opening:opening ?? null,p_search:search,p_page:page,
  }))
}

export async function loadRecruitment(context: unknown, input: unknown) {
  const { page, search, section, job, stage, opening, sort } = filters.parse(input)
  return workspace.parse(await call(context,'recruitment_workspace',{p_page:page,p_search:search,p_section:section,
    ...(opening ? {p_opening:opening} : job ? {p_job:job} : {}), ...(stage && {p_stage:stage}), ...(sort && {p_sort:sort})}))
}

export async function loadRecruitmentReport(context: unknown) {
  return recruitmentSummary(await loadRecruitment(context, reportQuery))
}

export async function loadEmployerProfile(context: unknown) {
  // Jobs omits submissions. Only the profile belongs in the settings response.
  const { role, portal } = await loadRecruitment(context, { section: 'Jobs', page: 1, search: '' })
  if (role !== 'owner') throw new Error('Employer profile unavailable')
  return portal
}

export async function loadCandidate(context:unknown,candidate:string,application?:string) {
  const data=candidateWorkspace.parse(await call(context,'recruitment_candidate_detail',{
    p_candidate:uuid.parse(candidate),p_application:uuid.optional().parse(application) ?? null,
  }))
  const row=data.rows[0]
  if (row.candidate!==candidate || row.erased || row.id!==(application ?? data.submissions[0].id)) throw new Error('Candidate unavailable')
  return data
}

export async function recruitmentMembers(context:unknown) {
  return member.array().parse(await call(context,'recruitment_members',{}))
}

export async function reviewSubmission(context: unknown, id: unknown) {
  return review.parse(await call(context,'recruitment_review',{p_id:uuid.parse(id)}))
}

export async function hiringSource(context: unknown, employee: unknown, contract: unknown) {
  return uuid.nullable().parse(await call(context,'recruitment_source',{
    p_employee:uuid.parse(employee),p_contract:uuid.nullable().parse(contract),
  }))
}

export async function saveRecruitment(context: unknown, input: unknown) {
  return uuid.parse(await call(context,'recruitment_change',{p_data:change.parse(input)}))
}

export async function assignHiringTerms(context:unknown, application:unknown, version:unknown, employee:unknown, terms:unknown) {
  return uuid.parse(await call(context,'recruitment_assign_contract',{
    p_application:uuid.parse(application),p_version:z.number().int().positive().parse(version),
    p_employee:uuid.parse(employee),p_terms:contractTerms.parse(terms),
  }))
}