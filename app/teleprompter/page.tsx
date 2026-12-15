"use client"

import { useSite } from "@/app/context/SiteContext"
import { Reader } from "./Reader"

export default function StandaloneTeleprompterPage() {
  const { currentSite } = useSite()
  return <Reader siteId={currentSite?.id} />
}