import type { Filters, Workspace } from './model'
import { tabs } from './model'

export type Section = Filters['section']
export const employerSettingsHref = '/settings?tab=hr'
export const destinations = {
  Overview: {key:'recruitment',href:'/hr/recruitment'},
  Jobs: {key:'hrJobs',href:'/hr/jobs'},
  Applications: {key:'hrApplications',href:'/hr/applications'},
  Candidates: {key:'hrCandidates',href:'/hr/candidates'},
  Interviews: {key:'hrInterviews',href:'/hr/interviews'},
  Offers: {key:'hrOffers',href:'/hr/offers'},
  Analytics: {key:'reportRecruitment',href:'/dashboard?tab=recruitment'},
} as const

const views: Record<Workspace['role'], readonly Section[]> = {
  owner: tabs,
  recruiter: tabs.filter(tab => tab !== 'Offers'),
  manager: ['Applications', 'Interviews'],
  approver: ['Offers'],
  interviewer: ['Interviews'],
}

export function sectionsFor(role: Workspace['role'], canAccess?: (key:string)=>boolean) {
  return views[role].filter(section=>!canAccess || canAccess(destinations[section].key))
}

export function candidateHref(candidate:string,application?:string) {
  return `${destinations.Candidates.href}/${candidate}${application?`?application=${application}`:''}`
}

export function jobHref(job:string) {
  return `${destinations.Jobs.href}/${job}`
}

export function pendingReviewHref(application:string,version:number,review:'hire'|'contract') {
  const params=new URLSearchParams({application,stage:review==='hire'?'Offer':'Hired',review,version:String(version)})
  return `${destinations.Offers.href}?${params}`
}