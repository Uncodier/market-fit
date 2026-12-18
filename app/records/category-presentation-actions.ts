"use server"

import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { CATEGORY_COMMENT_LIMIT, CATEGORY_COMMENT_PAGE_SIZE, type RecordCategoryComment } from "./lib/category-presentation"

const uuid = z.string().uuid().toLowerCase()
const body = z.string().min(1).max(CATEGORY_COMMENT_LIMIT * 2)
  .refine(text => [...text].length <= CATEGORY_COMMENT_LIMIT)
const comment = z.object({ id: uuid, body, created_at: z.string().datetime({ offset: true }), is_mine: z.boolean() })
const page = z.array(comment).max(CATEGORY_COMMENT_PAGE_SIZE)
type Failure = { error: string }
type ReadResult = { comments: RecordCategoryComment[]; error?: never } | (Failure & { comments?: never })
type WriteResult = { comment: RecordCategoryComment; error?: never } | (Failure & { comment?: never })

async function commentClient() {
  const client = await createClient()
  if (client._isDemo) return null
  const { data: { user }, error } = await client.auth.getUser()
  return error || !user || user.is_anonymous ? null : client
}

function databaseError(code?: string) {
  if (code === "PGRST202" || code === "42883") return "Category comments are not available on this database yet."
  if (code === "42501") return "The category is unavailable or you do not have permission."
  if (code === "55P03" || code === "40001") return "The category is changing. Reopen comments before posting again."
}

export async function getRecordCategoryComments(categoryId: string): Promise<ReadResult> {
  const category = uuid.safeParse(categoryId)
  if (!category.success) return { error: "Invalid category." }
  try {
    const client = await commentClient()
    if (!client) return { error: "Sign in to view category comments." }
    const { data, error } = await client.rpc("list_record_category_comments_v1", { p_category_id: category.data })
    if (error) return { error: databaseError(error.code) ?? "Unable to load category comments." }
    const result = page.safeParse(data)
    if (result.success) return { comments: result.data }
  } catch { /* Never expose private database or transport errors. */ }
  return { error: "Unable to load category comments." }
}

export async function addRecordCategoryComment(categoryId: string, text: string): Promise<WriteResult> {
  const category = uuid.safeParse(categoryId)
  const input = z.string().max(CATEGORY_COMMENT_LIMIT).trim().min(1).safeParse(text)
  if (!category.success) return { error: "Invalid category." }
  if (!input.success) return { error: `Enter a comment of up to ${CATEGORY_COMMENT_LIMIT} characters.` }
  try {
    const client = await commentClient()
    if (!client) return { error: "Sign in to post a category comment." }
    const { data, error } = await client.rpc("add_record_category_comment_v1", {
      p_category_id: category.data, p_body: input.data,
    }).single()
    if (error) {
      const message = databaseError(error.code)
      if (message) return { error: message }
    } else {
      const saved = comment.safeParse(data)
      if (saved.success && saved.data.is_mine && saved.data.body === input.data) return { comment: saved.data }
    }
  } catch { /* An uncertain insert must not be replayed automatically. */ }
  return { error: "Unable to confirm the comment. Reopen comments to check before posting again." }
}