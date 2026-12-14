"use client"

import Link from "next/link"
import { useEffect } from "react"
import useSWR from "swr"
import { useLocalization } from "@/app/context/LocalizationContext"
import { EntityAvatar, StatusDot } from "@/app/components/documents/document-list"
import { Button } from "@/app/components/ui/button"
import { Card, CardContent, CardHeader } from "@/app/components/ui/card"
import { getDemoClients } from "../demo-clients"
import { LeadDetailSkeleton } from "./LeadDetailSkeleton"

export function DemoClientDetail({ siteId, id }: { siteId: string; id: string }) {
  const { t } = useLocalization()
  const { data, error, isLoading, mutate } = useSWR(["demo-clients", siteId] as const, ([, key]) => getDemoClients(key), {
    keepPreviousData: false, revalidateOnFocus: false,
  })
  const client = data?.clients.find((row) => row.id === id)
  const segment = data?.segments.find((row) => row.id === client?.segment_id)?.name

  useEffect(() => {
    if (!client) return
    const previousTitle = document.title
    document.title = `${client.name} | ${t("layout.sidebar.leads")}`
    window.dispatchEvent(new CustomEvent("breadcrumb:update", { detail: { title: client.name, path: `/leads/${id}`, section: "leads" } }))
    return () => {
      document.title = previousTitle
      window.dispatchEvent(new CustomEvent("breadcrumb:update", { detail: { title: null, path: null, section: "leads" } }))
    }
  }, [client, id, t])

  if (isLoading) return <LeadDetailSkeleton />

  return <div className="flex-1 space-y-5 p-4 lg:p-8">
    <Button asChild variant="outline"><Link href="/leads">Back to clients</Link></Button>
    {error ? <div role="alert" className="space-y-3">
      <p>Unable to load demo client</p>
      <Button variant="outline" onClick={() => void mutate()}>{t("common.retry")}</Button>
    </div> : !client ? <p>Client not found</p> : <Card className="max-w-2xl">
      <CardHeader className="flex flex-row items-center gap-3">
        <EntityAvatar name={client.name} />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{client.name}</h1>
          <StatusDot status={client.status} label={t(`leads.tabs.${client.status === "not_qualified" ? "notQualified" : client.status}`)} />
        </div>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 sm:grid-cols-2">
          {[["Email", client.email], ["Phone", client.phone], ["Company", client.company], ["Position", client.position], ["Segment", segment]].map(([label, value]) => (
            <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="break-words">{value || "—"}</dd></div>
          ))}
        </dl>
      </CardContent>
    </Card>}
  </div>
}