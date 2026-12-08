"use server"

import { z } from "zod"
import { createClient } from "@/lib/supabase/server"

const uuid = z.string().uuid()
const status = z.object({ enrollmentState: z.string(), pendingReason: z.string().nullable(), employmentActive: z.boolean() })
export async function myEnrollment(siteId: string) {
  if (!uuid.safeParse(siteId).success) return { data: null, error: "Invalid site." }
  const client = await createClient(true)
  const { data: { user } } = await client.auth.getUser()
  if (!user) return { data: null, error: "Please sign in." }
  const { data, error } = await client.rpc("attendance_my_status", { p_site_id: siteId })
  const result = status.nullable().safeParse(data)
  return error || !result.success ? { data: null, error: "Unable to read your enrollment." } : { data: result.data, error: null }
}

export async function enrollAtSign(input: { token: string; displayName: string }) {
  const parsed = z.object({ token: uuid, displayName: z.string().trim().min(1).max(100) }).strict().safeParse(input)
  if (!parsed.success) return { error: "Enter your name and scan a valid sign." }
  const { scanAttendanceSign } = await import("@/app/attendance/clock-actions")
  const sign = await scanAttendanceSign({ token: parsed.data.token })
  if (!sign.data) return { error: "This sign is not available." }
  const client = await createClient(true)
  const { data: { user } } = await client.auth.getUser()
  if (!user) return { error: "Please sign in." }
  const { error } = await client.rpc("attendance_request_enrollment", {
    p_site_id: sign.data.siteId, p_location_id: sign.data.locationId, p_channel: "web", p_display_name: parsed.data.displayName,
  })
  return { error: error ? "Unable to complete enrollment. Contact HR to verify your existing profile." : null }
}