"use client"

import dynamic from "next/dynamic"
import { useParams } from "next/navigation"
import { useSite } from "@/app/context/SiteContext"
import { isKnownDemoSite } from "@/lib/demo-data/registry"
import { DemoRecordDetail } from "./components/DemoRecordDetail"
import { RecordDetailSkeleton } from "./components/RecordDetailSkeleton"

const RecordDetailPage = dynamic(() => import("./record-item-client"), {
  ssr: false,
  loading: () => <RecordDetailSkeleton />
})

export default function Page() {
  const { id } = useParams<{ id: string }>()
  const { currentSite, isLoading, requestScope } = useSite()
  if (isLoading) return <RecordDetailSkeleton />
  if (isKnownDemoSite(currentSite?.id)) return <DemoRecordDetail id={id} siteId={currentSite.id} />
  return <RecordDetailPage key={`${id}:${currentSite?.id}:${requestScope?.actorId}`} />
}
