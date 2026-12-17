import { promptImageUrl } from "@/app/lib/prompt-image-url"
import { recordUuid } from "./record-uuid"
import type { ValidatedTemplateField } from "./template-validation"

// Dimensions participate in the site-scoped image cache key. Keep both views on the same rendition.
const coverSize = 400
const maxPromptLength = 3000

export function recordGeneratedCover(field: ValidatedTemplateField, value: unknown, siteId?: string) {
  if (field.hidden || field.aiPreview?.enabled !== true || !siteId || !recordUuid.test(siteId)) return null
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return null
  const text = String(value).slice(0, maxPromptLength).replace(/[\r\n\t]+/g, " ")
  if (!text.trim()) return null
  const template = field.aiPreview.promptTemplate
  const parts = (typeof template === "string" && template || "Generate an image about: {value}").slice(0, maxPromptLength).split("{value}")
  let prompt = parts[0]
  for (let i = 1; i < parts.length && prompt.length < maxPromptLength; i++) {
    prompt += text.slice(0, maxPromptLength - prompt.length)
    prompt += parts[i].slice(0, maxPromptLength - prompt.length)
  }
  prompt = prompt.replace(/[\r\n\t]+/g, " ").trim()
  if (!prompt || prompt === "." || prompt === ".." || /[\u0000-\u001f\u007f]/u.test(prompt)) return null
  return promptImageUrl(prompt, coverSize, siteId)
}