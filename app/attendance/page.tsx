'use client'

import Loading from './loading'
import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { AttendanceWorkspace, type AttendanceScope } from './components/attendance-workspace'
import { PunchTable } from './components/punch-table'
import { OpenShifts } from './open-shifts'
import { AdminCorrections } from './admin-corrections'

function ShiftList({ siteId, actorId, location }: AttendanceScope) {
  return <OpenShifts siteId={siteId} actorId={actorId} locationId={location} />
}

function CorrectionList({ siteId, actorId, location }: AttendanceScope) {
  return <AdminCorrections siteId={siteId} actorId={actorId} locationId={location} />
}

const collections = { records: PunchTable, shifts: ShiftList, corrections: CorrectionList }

function AttendanceCollections() {
  const requested = useSearchParams().get('view')
  const view = requested === 'shifts' || requested === 'corrections' ? requested : 'records'
  function select(next: string) {
    if (next === view || !Object.hasOwn(collections, next)) return
    const url = new URL(window.location.href)
    if (next === 'records') url.searchParams.delete('view')
    else url.searchParams.set('view', next)
    window.history.pushState(null, '', url)
  }
  return <AttendanceWorkspace view={view} onViewChange={select} Content={collections[view]} />
}

export default function AttendancePage() {
  return <Suspense fallback={<Loading />}><AttendanceCollections /></Suspense>
}
