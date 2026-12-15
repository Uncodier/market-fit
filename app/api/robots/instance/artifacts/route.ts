import type { QueryResult } from '@/app/api/_shared/query-result';
import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/server"
import { requireUnrestrictedLocationAccess } from "@/lib/auth/location-boundary.server"
import { userCanOnSite } from "@/lib/permissions/site-access"
import { checkInstanceParent } from "@/lib/robots/inherited-instance-access.server"

type Artifact = { id: string; user_id: string; site_id: string | null; instance_id: string };

export async function POST(request: NextRequest) {
  try {
    const access = await requireUnrestrictedLocationAccess()
    if (access.error) return access.error
    const { supabase, user } = access

    const body = await request.json()
    const ids = Array.isArray(body?.ids) ? body.ids.filter((id: unknown) => typeof id === "string") : []

    if (ids.length === 0) {
      return NextResponse.json({ success: true })
    }

    const { data: rows, error: fetchError }: QueryResult<Artifact[]> = await supabase
      .from("instance_artifacts")
      .select("id, user_id, site_id, instance_id")
      .in("id", ids)

    if (fetchError) {
      return NextResponse.json(
        { success: false, error: { message: fetchError.message } },
        { status: 500 }
      )
    }

    if (!rows?.length) {
      return NextResponse.json({ success: true })
    }

    const parents = new Map(rows.map(row => [row.instance_id, row.site_id]))
    for (const [instanceId, siteId] of parents) {
      if (!siteId || !instanceId || !await checkInstanceParent(supabase, instanceId, siteId)) {
        return NextResponse.json({ success: false, error: { message: "Permission denied" } }, { status: 403 })
      }
    }

    const siteIds = [...new Set(rows.map((row) => row.site_id).filter((id): id is string => Boolean(id)))]
    for (const siteId of siteIds) {
      const canDismiss = await userCanOnSite(supabase, siteId, "update")
      const ownsRows = rows
        .filter((row) => row.site_id === siteId)
        .every((row) => row.user_id === user.id)
      if (!canDismiss && !ownsRows) {
        return NextResponse.json(
          { success: false, error: { message: "Permission denied" } },
          { status: 403 }
        )
      }
    }

    // Table DELETE is granted to service_role only. Authorize above, then delete.
    const service = await createServiceClient()
    const { error: deleteError } = await service
      .from("instance_artifacts")
      .delete()
      .in("id", rows.map((row) => row.id))

    if (deleteError) {
      return NextResponse.json(
        { success: false, error: { message: deleteError.message } },
        { status: 500 }
      )
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Error deleting instance artifacts:", error)
    return NextResponse.json(
      { success: false, error: { message: "Internal server error" } },
      { status: 500 }
    )
  }
}
