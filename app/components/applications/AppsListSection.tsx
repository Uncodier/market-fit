"use client"

import { fetchRead } from "@/lib/http/fetch-read"
import React, { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useSite } from "@/app/context/SiteContext"
import { useLocalization } from "@/app/context/LocalizationContext"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/app/components/ui/card"
import { Badge } from "@/app/components/ui/badge"
import { Skeleton } from "@/app/components/ui/skeleton"
import { Database, ExternalLink, ArrowRight, Bot, FileText, Database as DatabaseIcon } from "@/app/components/ui/icons"
import { Button } from "@/app/components/ui/button"
import { Alert, AlertDescription } from "@/app/components/ui/alert"

import { ViewType } from "@/app/components/view-selector"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { formatDistanceToNow } from "date-fns"
import { robotsInstanceHref } from "@/lib/navigation/robots-instance"
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/app/components/ui/table"
import { 
  DocumentListHead, 
  DocumentListRow, 
  EntityCell, 
  StatusDot, 
  documentListShellClassName,
  documentRowAccent
} from "@/app/components/documents/document-list"

interface TenantRecord {
  requirement_id: string
  tenant_id: string
  schema: string
  bucket: string | null
}

interface RequirementRecord {
  id: string
  title: string
  status: string
}

interface TenantApp extends RequirementRecord {
  apps_tenants: Omit<TenantRecord, "requirement_id">[]
  preview_url?: string | null
  instance_id?: string | null
  last_instance_log?: { message: string, created_at: string } | null
  detailsLoading?: boolean
}

interface AppsListSectionProps {
  searchQuery?: string
  viewMode?: ViewType
  robotInstanceId?: string
  sortBy?: string
}

export function AppsListSection({ searchQuery = "", viewMode = "kanban", robotInstanceId, sortBy = "newest" }: AppsListSectionProps) {
  const { currentSite, isLoading: isSiteLoading } = useSite()
  const { t } = useLocalization()
  const searchParams = useSearchParams()
  const paramSiteId = searchParams?.get('siteId')
  const effectiveSiteId = currentSite?.id || paramSiteId
  if (isSiteLoading) return <DatabaseListSkeleton viewMode={viewMode} />
  if (!effectiveSiteId) return <p role="status" className="text-sm text-muted-foreground">{t("settings.empty.noSite")}</p>

  return <DatabaseList key={JSON.stringify([effectiveSiteId, robotInstanceId, sortBy])} siteId={effectiveSiteId}
    searchQuery={searchQuery} viewMode={viewMode} robotInstanceId={robotInstanceId} sortBy={sortBy}
    isArtifact={searchParams.get("artifact") === "true"} />
}

function DatabaseListSkeleton({ viewMode }: { viewMode: ViewType }) {
  return (
    <div className={viewMode === "table" ? "space-y-4" : "grid gap-4 md:grid-cols-2"}>
      <Skeleton className="h-[120px] w-full rounded-lg" />
      <Skeleton className="h-[120px] w-full rounded-lg" />
    </div>
  )
}

function DatabaseList({ siteId, isArtifact, searchQuery, viewMode, robotInstanceId, sortBy }: {
  siteId: string; isArtifact: boolean; searchQuery: string; viewMode: ViewType; robotInstanceId?: string; sortBy: string
}) {
  const { t } = useLocalization()
  const router = useRouter()
  
  const handleTenantClick = (tenantId: string, schema: string) => {
    let url = `/applications/database/${tenantId}?schema=${schema}`
    if (isArtifact) {
      url += "&artifact=true"
      if (robotInstanceId) {
        url += `&robotInstanceId=${robotInstanceId}`
      }
    }
    router.push(url)
  }
  
  const [apps, setApps] = useState<TenantApp[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    async function fetchTenants() {
      try {
        const params = new URLSearchParams({ siteId, sort: sortBy })
        if (robotInstanceId) params.set("robotInstanceId", robotInstanceId)
        const response = await fetchRead(`/api/applications/tenants?${params}`, { signal })
        if (!response.ok) throw new Error(`Database list request failed (${response.status})`)
        const data = await response.json()
        if (!Array.isArray(data?.tenants)) throw new Error("Invalid database list response")

        if (!signal.aborted) {
          // Initialize apps with detailsLoading true
          const initialApps: TenantApp[] = data.tenants.map((app: TenantApp) => ({
            ...app,
            detailsLoading: true,
            preview_url: null,
            instance_id: null,
            last_instance_log: null
          }))
          setApps(initialApps)
          setLoading(false)

          // Fetch extra details asynchronously
          if (initialApps.length > 0) {
            const reqIds = initialApps.map(a => a.id)
            fetch('/api/applications/requirements-details', {
              method: 'POST',
              signal,
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ requirementIds: reqIds })
            })
            .then(res => res.json())
            .then(detailsData => {
              if (!signal.aborted && detailsData.details) {
                setApps(currentApps => currentApps.map(app => ({
                  ...app,
                  detailsLoading: false,
                  preview_url: detailsData.details[app.id]?.preview_url || null,
                  instance_id: detailsData.details[app.id]?.instance_id || null,
                  last_instance_log: detailsData.details[app.id]?.last_instance_log || null
                })))
              } else if (!signal.aborted) {
                setApps(currentApps => currentApps.map(app => ({ ...app, detailsLoading: false })))
              }
            })
            .catch(err => {
              if (!signal.aborted) {
                console.error("Error fetching requirement details:", err)
                setApps(currentApps => currentApps.map(app => ({ ...app, detailsLoading: false })))
              }
            })
          }
        }
      } catch (error) {
        if (signal.aborted) return
        console.error("Error fetching tenants:", error)
        setLoadFailed(true)
        setLoading(false)
      }
    }

    fetchTenants()

    return () => controller.abort()
  }, [siteId, robotInstanceId, sortBy, retry])

  if (loading) return <DatabaseListSkeleton viewMode={viewMode} />
  if (loadFailed) {
    return <Alert variant="destructive">
      <AlertDescription>{t("workspaceEmpty.databases.error")}</AlertDescription>
      <Button variant="outline" size="sm" className="mt-3" onClick={() => {
        setLoadFailed(false)
        setLoading(true)
        setRetry(value => value + 1)
      }}>{t("common.retry")}</Button>
    </Alert>
  }

  const filteredApps = apps.filter(app => {
    if (!searchQuery) return true
    const query = searchQuery.toLowerCase()
    return (
      app.title.toLowerCase().includes(query) ||
      app.id.toLowerCase().includes(query) ||
      (app.preview_url && app.preview_url.toLowerCase().includes(query))
    )
  })

  if (filteredApps.length === 0) {
    return (
      <EmptyCard fill
        variant="fancy" 
        icon={<Database />}
        title={apps.length === 0 
          ? (t("applications.noTenantsFound") || "No tenant databases found")
          : (t("applications.noSearchMatch") || "No matching databases found")}
        description={apps.length === 0 
          ? t("workspaceEmpty.databases.description")
          : (t("applications.tryAdjustingSearch") || "Try adjusting your search terms.")}
      />
    )
  }

  return (
    <div className={documentListShellClassName()}>
      <Table className="min-w-[760px]">
        <TableHeader className="sticky top-0 z-10 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
          <TableRow className="hover:bg-transparent">
            <DocumentListHead className="w-[30%]">{t("applications.table.project") || "Project"}</DocumentListHead>
            <DocumentListHead className="w-[15%]">{t("applications.table.status") || "Status"}</DocumentListHead>
            <DocumentListHead className="w-[35%]">{t("applications.table.logs") || "Logs / Preview"}</DocumentListHead>
            <DocumentListHead className="w-[20%]" align="right">{t("applications.table.actions") || "Actions"}</DocumentListHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {filteredApps.map((app) => {
            const tenant = app.apps_tenants[0]

            return (
              <DocumentListRow 
                key={app.id}
                onClick={() => handleTenantClick(tenant.tenant_id, tenant.schema)}
                accent="none"
              >
                <TableCell className="py-3.5">
                  <EntityCell 
                    name={app.title} 
                    secondary={`Req ID: ${app.id.slice(0, 8)}`} 
                    secondaryMono 
                  />
                </TableCell>
                <TableCell className="py-3.5">
                  <StatusDot status={app.status === 'completed' ? 'active' : app.status} label={app.status} />
                </TableCell>
                <TableCell className="py-3.5 max-w-[300px]">
                  {app.detailsLoading ? (
                    <div className="space-y-2 w-full">
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-3/4" />
                    </div>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      {app.preview_url ? (
                        <a 
                          href={app.preview_url} 
                          target="_blank" 
                          rel="noreferrer"
                          className="flex items-center gap-1 text-sm font-medium text-primary hover:underline truncate"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {app.preview_url.replace(/^https?:\/\//, '')}
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                        </a>
                      ) : (
                        <div className="text-sm text-muted-foreground italic">No preview URL</div>
                      )}
                      
                      {app.last_instance_log ? (
                        <div className="text-xs text-muted-foreground">
                          <span className="font-medium">
                            {formatDistanceToNow(new Date(app.last_instance_log.created_at), { addSuffix: true })}:
                          </span>{" "}
                          <span className="line-clamp-1 opacity-80" title={app.last_instance_log.message}>
                            {app.last_instance_log.message}
                          </span>
                        </div>
                      ) : (
                        <div className="text-xs text-muted-foreground italic">No logs available</div>
                      )}
                    </div>
                  )}
                </TableCell>
                <TableCell className="py-3.5 text-right">
                  <div className="flex items-center justify-end gap-2 flex-wrap">
                    {app.instance_id && (
                      <Button 
                        variant="secondary" 
                        size="sm" 
                        className="h-8 text-xs transition-colors"
                        onClick={(e) => {
                          e.stopPropagation()
                          router.push(robotsInstanceHref(app.instance_id!))
                        }}
                      >
                        <Bot className="h-3 w-3 mr-1.5 opacity-70" />
                        Instance
                      </Button>
                    )}
                    
                    <Button 
                      variant="secondary" 
                      size="sm" 
                      className="h-8 text-xs transition-colors"
                      onClick={(e) => {
                        e.stopPropagation()
                        router.push(`/applications/database/${tenant.tenant_id}?schema=${tenant.schema}`)
                      }}
                    >
                      <DatabaseIcon className="h-3 w-3 mr-1.5 opacity-70" />
                      Database
                    </Button>

                    <Button 
                      variant="secondary" 
                      size="sm" 
                      className="h-8 text-xs transition-colors"
                      onClick={(e) => {
                        e.stopPropagation()
                        router.push(`/requirements/${app.id}`)
                      }}
                    >
                      <FileText className="h-3 w-3 mr-1.5 opacity-70" />
                      Req
                    </Button>
                  </div>
                </TableCell>
              </DocumentListRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}