'use client'

import { SWRConfig } from 'swr'
import { useSearchParams } from 'next/navigation'
import { useSite } from '@/app/context/SiteContext'
import { useScreenAccess } from '@/app/context/ScreenAccessContext'
import { getDemoSiteId } from '@/lib/demo-utils'
import { getWorkforceDemo } from '@/lib/demo-data/workforce'
import { scopeSchema, uuid } from '../people-contract'
import { RecruitmentWorkspace } from './workspace'
import { CandidateDetail } from './candidate-detail'
import { pendingFilters, stages } from './model'
import { PendingReview } from './pending-review'
import { CandidateSkeleton, PendingReviewSkeleton, RecruitmentSkeleton } from './skeletons'
import { destinations, type Section } from './destinations'

export function RecruitmentScreen({ section = 'Overview', opening, candidate }: { section?:Section; opening?:string; candidate?:string }) {
  const { currentSite, requestScope, isLoading, workspaceAccessLost, error } = useSite()
  const access = useScreenAccess()
  const site = currentSite?.id
  const selected = getDemoSiteId()
  const params=useSearchParams()
  const target = uuid.safeParse(params.get('application'))
  const stage=section==='Candidates' && params.get('stage')==='Talent' ? 'Talent' : stages.find(value=>value===params.get('stage'))
  const demo = selected && site===selected ? getWorkforceDemo(selected) : null
  const scope = scopeSchema.safeParse({site,actor:requestScope?.actorId})
  const key = candidate ? 'hrCandidates' : opening ? 'hrJobs' : destinations[section].key
  const allowed = !selected && scope.success && requestScope?.siteId===site && access.isReady &&
    access.canAccessNavKey('recruitment') && access.canAccessNavKey(key)
  if (isLoading || (!demo && access.screenScopeStatus==='loading')) {
    if (candidate) return <CandidateSkeleton/>
    if (section === 'Offers' && params.has('pending')) return <PendingReviewSkeleton/>
    return <RecruitmentSkeleton section={section} opening={!!opening}/>
  }
  if (workspaceAccessLost || error || (!demo && !allowed)) return <p className="p-6" role="alert">Recruitment access unavailable.</p>
  const source = demo ? {demo} : allowed && scope.success ? {scope:scope.data} : null
  if (!source) return null
  if (candidate && params.has('application') && (!target.success || params.getAll('application').length!==1)) {
    return <p className="p-6" role="alert">Candidate unavailable.</p>
  }
  const canAccess=demo ? undefined : access.canAccessNavKey
  const pending=params.get('pending')
  const review=params.get('review')
  const version=params.get('version')
  if (section==='Offers' && (pending!==null || review!==null || version!==null)) {
    const unavailable=<p role="alert" className="p-6">Review unavailable. Reopen Offers.</p>
    if (!source.scope || demo || !canAccess || ((pending==='contract' || review==='contract') && !canAccess('contracts'))) return unavailable
    if (pending!==null) {
      const parsed=pendingFilters.safeParse({pending,opening:params.get('opening') ?? undefined,page:1,search:''})
      if (!parsed.success || params.getAll('pending').length!==1 || params.getAll('opening').length>1 ||
        params.has('stage') || params.has('application') || review!==null || version!==null) return unavailable
      const key=JSON.stringify([source.scope,parsed.data])
      return <SWRConfig key={key} value={{provider:()=>new Map()}}><PendingReview scope={source.scope} initial={parsed.data}/></SWRConfig>
    }
    if (!target.success || !version || !/^[1-9][0-9]{0,9}$/.test(version) || params.has('opening') ||
      ['application','review','version','stage'].some(k=>params.getAll(k).length!==1) ||
      !((review==='hire' && stage==='Offer') || (review==='contract' && stage==='Hired'))) return unavailable
  }
  const candidateView=params.get('tab')==='offers'?'Offers':params.get('tab')==='cvs'?'CVs':undefined
  return <SWRConfig key={`${site}:${demo?'demo':requestScope?.actorId}`} value={{provider:()=>new Map(),shouldRetryOnError:false}}>
    {candidate ? <CandidateDetail key={`${candidate}:${target.data}:${candidateView}`} source={source} candidate={candidate}
      application={target.data} canAccess={canAccess} initialView={candidateView}/> :
      <RecruitmentWorkspace key={`${section}:${opening}:${target.data}:${stage}:${version}`} source={source} application={target.data}
        reviewVersion={section==='Offers' && version ? Number(version) : undefined}
        initialSection={section} initialStage={stage} opening={opening} canAccess={canAccess}/>}
  </SWRConfig>
}