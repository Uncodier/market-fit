"use client"

import dynamic from "next/dynamic"
import { RequirementSkeleton } from "./RequirementSkeleton"

const RequirementDetailPage = dynamic(() => import("./requirement-item-client"), {
  ssr: false,
  loading: () => <RequirementSkeleton />,
})

export default function Page(props: { params: Promise<{ id: string }> }) {
  return <RequirementDetailPage {...props} />
}
