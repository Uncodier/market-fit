import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireUnrestrictedLocationAccess } from "@/lib/auth/location-boundary.server"
import { processRecordEmbeddingsById } from "@/app/records/lib/record-embedding-worker"
import {
  acquireSemaphore,
  hashRedisKeyPart,
  releaseSemaphore,
} from "@/lib/redis/control-plane"
import { isRedisConfigured } from "@/lib/redis/upstash-rest"

const bodySchema = z.object({
  record_id: z.string().uuid(),
  changed_node_ids: z.array(z.string().uuid()).max(200).optional(),
}).strict()

export const maxDuration = 60

export async function POST(request: NextRequest) {
  try {
    const input = bodySchema.parse(await request.json())
    const access = await requireUnrestrictedLocationAccess()
    if (access.error) return access.error
    const { supabase } = access

    const { data: record, error: recordError } = await supabase
      .from("records")
      .select("id, record_can_edit")
      .eq("id", input.record_id)
      .maybeSingle()
    if (recordError) throw recordError
    if (!record) {
      return NextResponse.json({ error: "Record not found" }, { status: 404 })
    }
    if (record.record_can_edit !== true) {
      return NextResponse.json({ error: "Editing access is required to index a record" }, { status: 403 })
    }

    let semaphoreKey: string | null = null
    let ownerToken: string | null = null
    if (isRedisConfigured()) {
      semaphoreKey = `sem:v1:record-embedding:${await hashRedisKeyPart(input.record_id)}`
      ownerToken = crypto.randomUUID()
      const admitted = await acquireSemaphore(
        semaphoreKey,
        ownerToken,
        1,
        60_000
      )
      if (!admitted) {
        return NextResponse.json(
          { error: "This record is already being indexed" },
          { status: 429, headers: { "Retry-After": "5" } }
        )
      }
    }

    try {
      const result = await processRecordEmbeddingsById({
        recordId: input.record_id,
        requestedNodeIds: input.changed_node_ids,
      })
      return NextResponse.json({ success: true, ...result })
    } finally {
      if (semaphoreKey && ownerToken) {
        await releaseSemaphore(semaphoreKey, ownerToken)
      }
    }
  } catch (error) {
    console.error("[record embedding]", error)
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Invalid embedding request" }, { status: 400 })
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to index record" },
      { status: 500 }
    )
  }
}
