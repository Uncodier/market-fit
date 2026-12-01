"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { isScreenBlocked } from "@/lib/auth/screen-access"
import { lookupCurrentUserSiteRole } from "@/lib/auth/site-role-lookup"
import { readWorkspaceScreenScope } from "@/lib/permissions/workspace-screen-scope"
import { createClient } from "@/lib/supabase/server"
import { copyFieldsSchema, type CopyFields, type CopywritingItem } from "./copywriting-model"
import { canonicalCopyToken, copyTemplateSchema, hasTemplateMarkers, WHATSAPP_TEMPLATE_TAG, whatsappTemplateSourceTag, type CopyTemplateDraft } from "./template-model"
import { userCanOnSite } from "@/lib/permissions/site-access"
import { canAccessUnscopedSite } from "@/lib/permissions/location-boundary"

const projection = "id, title, content, copy_type, status, target_audience, use_case, notes, tags"
const uuid = z.string().uuid()

async function authorize(siteId: string) {
  uuid.parse(siteId)
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user || user.is_anonymous) throw new Error("Copywriting access denied")

  const scope = await readWorkspaceScreenScope(supabase, user.id, siteId, AbortSignal.timeout(8000))
  if ((scope.status !== "ready" && scope.status !== "legacy") ||
      isScreenBlocked(scope.role, scope.blockedScreens, "copywriting")) {
    throw new Error("Copywriting access denied")
  }
  const role = scope.status === "legacy" ? await lookupCurrentUserSiteRole(supabase, siteId) : scope.role
  if (!role) throw new Error("Copywriting access denied")
  return { supabase, actorId: user.id, role, scope, canWrite: role === "owner" || role === "admin" || role === "collaborator" }
}

export async function getCopywriting(siteId: string): Promise<{ items: CopywritingItem[]; canWrite: boolean }> {
  const { supabase, canWrite } = await authorize(siteId)
  const { data, error } = await supabase.from("copywriting").select(projection)
    .eq("site_id", siteId).order("created_at", { ascending: false }).order("id")
  if (error) throw new Error("Failed to load copywriting")
  return { items: data ?? [], canWrite }
}

// Project only non-secret sender configuration, not access tokens or credentials.
const senderSlots = ["whatsapp", "agent_whatsapp"] as const
const senderFields = ["status", "account_sid", "existingNumber", "from_number", "enabled", "license_suspended"] as const
const templateContextFields = ["default_locale", ...senderSlots.flatMap(slot => [
  ...senderFields.map(field => `${slot}_${field}:channels->${slot}->${field}`),
  `${slot}_disabled:channels->${slot}->_license->manually_disabled`,
])].join(",")

// Match the routed-text worker's Meta language codes, including its default.
const templateLanguages = new Set("af sq ar az bn bg ca zh_CN zh_HK zh_TW hr cs da nl en en_GB en_US et fil fi fr ka de el gu ha he hi hu id ga it ja kn kk rw ko ky lo lv lt mk ms ml mr nb fa pl pt_BR pt_PT pa ro ru sr sk sl es es_AR es_ES es_MX sw sv ta te th tr uk ur uz vi zu".split(" "))
function templateLanguage(value: unknown) {
  if (value == null || value === "") return "en"
  if (typeof value !== "string" || !/^[a-z]{2,3}(?:[-_][a-z]{2})?$/i.test(value.trim())) return null
  const [base, region] = value.trim().toLowerCase().split(/[-_]/)
  const regional = `${base}_${region?.toUpperCase()}`
  return templateLanguages.has(regional) ? regional : templateLanguages.has(base) ? base : null
}

function configuredTemplateAccounts(context: Record<string, unknown>): string[] {
  return senderSlots.flatMap(slot => {
    const account = context[`${slot}_account_sid`]
    const sender = context[`${slot}_existingNumber`] || context[`${slot}_from_number`]
    return ["connected", "synced", "active"].includes(String(context[`${slot}_status`])) &&
      context[`${slot}_enabled`] !== false && !context[`${slot}_disabled`] && !context[`${slot}_license_suspended`] &&
      typeof sender === "string" && /^(?:whatsapp:)?\+[1-9]\d{6,14}$/.test(sender) &&
      typeof account === "string" && /^AC[0-9a-f]{32}$/i.test(account) ? [account] : []
  })
}

// The provider reference numbers named merge fields in first-occurrence order.
// Mirror the delivery API's aliases; never normalize the surrounding copy text.
function exactCatalogBody(body: string) {
  const names: string[] = []
  const marker = /\{\{\s*([a-z_][\w.-]*)\s*\}\}/gi
  if (hasTemplateMarkers(body.replace(marker, ""))) return null // malformed or unbound numbered placeholder
  const text = body.replace(marker, (_, name: string) => {
    const path = canonicalCopyToken(name)
    if (!names.includes(path)) names.push(path)
    return `{{${names.indexOf(path) + 1}}}`
  })
  return { text, names }
}

/** Catalog hint only: the registry is per Twilio account, not per sender number or conversation.
 * Only delivery resolves the actual route and checks the provider's current approval. */
export async function getCopyTemplateApproval(siteId: string, copyId: string, expectedContent?: string): Promise<"approved" | "unverified" | "missing"> {
  uuid.parse(copyId)
  const { supabase } = await authorize(siteId)
  if (supabase._isDemo) return "unverified" // Demo fixtures cannot supply provider evidence.
  if (!await canAccessUnscopedSite(supabase, siteId)) throw new Error("Template lookup denied")
  const { data: copy, error } = await supabase.from("copywriting").select("content")
    .eq("site_id", siteId).eq("id", copyId).maybeSingle()
  if (error) return "unverified"
  if (!copy) return "missing"
  const body = copy.content
  if (typeof body !== "string" || !body.trim() || body.length > 1024 ||
      (expectedContent !== undefined && expectedContent !== body)) return "unverified"
  const template = exactCatalogBody(body)
  if (!template) return "unverified"

  const { data: context, error: contextError } = await supabase.from("settings").select(templateContextFields)
    .eq("site_id", siteId).maybeSingle()
  if (contextError || !context) return "unverified"
  const accounts = configuredTemplateAccounts(context)
  const language = templateLanguage(context.default_locale)
  if (!accounts.length || !language) return "unverified"

  let query = supabase.from("whatsapp_templates").select("template_sid")
    .eq("site_id", siteId).in("account_sid", accounts).eq("language", language)
    .eq("templated_body", template.text).eq("status", "approved")
  // JSONB equality includes order and length (containment would not).
  if (template.names.length) query = query.eq("placeholder_map", JSON.stringify(template.names))
  const { data: reference, error: registryError } = await query.limit(1).maybeSingle()
  if (registryError) return "unverified"
  if (!reference) return "missing"
  return typeof reference.template_sid === "string" && /^HX[0-9a-f]{32}$/i.test(reference.template_sid) ? "approved" : "unverified"
}

export async function saveCopywriting(siteId: string, id: string | null, input: CopyFields): Promise<CopywritingItem> {
  if (id !== null) uuid.parse(id)
  const fields = copyFieldsSchema.parse(input)
  const { supabase, actorId, canWrite } = await authorize(siteId)
  if (!canWrite) throw new Error("Copywriting write denied")

  const values = {
    ...fields,
    target_audience: fields.target_audience || null,
    use_case: fields.use_case || null,
    notes: fields.notes || null,
  }
  const table = supabase.from("copywriting")
  const query = id === null
    ? table.insert({ ...values, site_id: siteId, user_id: actorId })
    : table.update({ ...values, updated_at: new Date().toISOString() }).eq("site_id", siteId).eq("id", id)
  const { data, error } = await query.select(projection).single()
  if (error || !data) throw new Error("Failed to save copywriting")

  revalidatePath("/copywriting")
  return data
}

export async function createCopyTemplate(siteId: string, copyId: string, input: CopyTemplateDraft): Promise<{ id: string; item?: CopywritingItem }> {
  uuid.parse(copyId)
  const draft = copyTemplateSchema.parse(input)
  const { supabase, actorId, scope, role, canWrite } = await authorize(siteId)
  if (!canWrite || (draft.kind === "newsletter" && isScreenBlocked(role, scope.blockedScreens, "content")) ||
      !await canAccessUnscopedSite(supabase, siteId)) {
    throw new Error("Template write denied")
  }
  const { data: source, error: sourceError } = await supabase.from("copywriting").select("id, target_audience, use_case, notes, tags")
    .eq("site_id", siteId).eq("id", copyId).maybeSingle()
  if (sourceError || !source) throw new Error("Source copy unavailable")

  if (draft.kind === "newsletter") {
    if (!await userCanOnSite(supabase, siteId, "insert")) throw new Error("Template creation denied")
    const { data, error } = await supabase.from("content").insert({
      site_id: siteId, user_id: actorId, author_id: actorId, title: draft.title, text: draft.body,
      type: "newsletter", status: "draft", metadata: { source_copywriting_id: source.id },
    }).select("id").single()
    if (error || !data) throw new Error("Failed to create newsletter draft")
    revalidatePath("/content")
    return { id: data.id }
  }

  const isTemplate = source.tags?.includes(WHATSAPP_TEMPLATE_TAG)
  const linkedTags = [WHATSAPP_TEMPLATE_TAG, whatsappTemplateSourceTag(source.id)]
  let targetId = isTemplate ? source.id : undefined
  if (!targetId) {
    const { data: linked, error } = await supabase.from("copywriting").select("id")
      .eq("site_id", siteId).contains("tags", linkedTags).maybeSingle()
    if (error) throw new Error("Linked WhatsApp draft unavailable")
    targetId = linked?.id
  }
  if (!await userCanOnSite(supabase, siteId, targetId ? "update" : "insert")) {
    throw new Error("Template write denied")
  }

  const table = supabase.from("copywriting")
  const query = targetId
    ? table.update({ title: draft.title, content: draft.body, updated_at: new Date().toISOString() })
      .eq("site_id", siteId).eq("id", targetId).contains("tags", isTemplate ? [WHATSAPP_TEMPLATE_TAG] : linkedTags)
    : table.insert({
      site_id: siteId, user_id: actorId, title: draft.title, content: draft.body, copy_type: "other", status: "draft",
      target_audience: source.target_audience, use_case: source.use_case, notes: source.notes,
      tags: [...new Set([...(source.tags ?? []), ...linkedTags])],
    })
  const { data, error } = await query.select(projection).single()
  if (error || !data) throw new Error("Failed to save WhatsApp draft")
  revalidatePath("/copywriting")
  return { id: data.id, item: data }
}

export async function findCopyTestRecipients(siteId: string, term: string, kind: CopyTemplateDraft["kind"]) {
  const search = z.string().trim().min(2).max(100).parse(term)
  const channel = z.enum(["newsletter", "whatsapp"]).parse(kind)
  const { supabase, canWrite, role, scope } = await authorize(siteId)
  if (!canWrite || isScreenBlocked(role, scope.blockedScreens, "leads") || isScreenBlocked(role, scope.blockedScreens, "chat") ||
      !await canAccessUnscopedSite(supabase, siteId)) throw new Error("Recipient search denied")
  const field = /^[^\s@]+@[^\s@]+$/.test(search) ? "email" : /^\+\d+$/.test(search) ? "phone" : "name"
  // Exact destinations or a bounded literal prefix search; do not expose the entire CRM.
  const list = supabase.from("leads").select("id, name, email, phone").eq("site_id", siteId)
    .not(channel === "newsletter" ? "email" : "phone", "is", null).order("name").limit(15)
  const { data, error } = await (field === "name" ? list.ilike(field, `${search.replace(/[\\%_*]/g, "\\$&")}%`) : list.eq(field, search))
  if (error) throw new Error("Recipient search unavailable")
  const rows: { id: string; name: string | null; email: string | null; phone: string | null }[] = data ?? []
  return rows.flatMap(lead => {
    const address = channel === "newsletter" ? lead.email : lead.phone
    if (typeof address !== "string" || !(channel === "newsletter" ? z.string().email().safeParse(address).success && address !== "no-email@example.com" : /^\+[1-9]\d{6,14}$/.test(address))) return []
    return [{ id: lead.id, label: `${lead.name || address}${lead.name ? ` · ${address}` : ""}` }]
  })
}