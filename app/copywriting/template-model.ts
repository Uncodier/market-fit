import { z } from "zod"

export const copyTemplateKind = z.enum(["newsletter", "whatsapp"])
export type CopyTemplateKind = z.infer<typeof copyTemplateKind>
export const WHATSAPP_TEMPLATE_TAG = "whatsapp-template"
export const whatsappTemplateSourceTag = (copyId: string) => `whatsapp-template-source:${copyId}`

const mergeAliases: Record<string, string> = {
  name: "lead.name", firstname: "lead.first_name", first_name: "lead.first_name", email: "lead.email", phone: "lead.phone", company: "lead.company",
  "lead.full_name": "lead.name", "lead.fullname": "lead.name", "lead.nombre": "lead.name", "lead.display_name": "lead.name",
  "lead.mail": "lead.email", "lead.correo": "lead.email", "lead.e_mail": "lead.email", "lead.phone_number": "lead.phone",
  "lead.mobile": "lead.phone", "lead.telefono": "lead.phone", "lead.tel": "lead.phone", "lead.company_name": "lead.company",
  "lead.empresa": "lead.company", "lead.organization": "lead.company", "lead.org": "lead.company", "lead.job_title": "lead.position",
  "lead.title": "lead.position", "lead.puesto": "lead.position", "lead.cargo": "lead.position", "site.site_name": "site.name", "site.site": "site.name",
}
export function canonicalCopyToken(name: string) {
  const key = name.trim().toLowerCase()
  return Object.prototype.hasOwnProperty.call(mergeAliases, key) ? mergeAliases[key] : key
}

const placeholder = /\{\{[ \t]*([\w.-]+)[ \t]*\}\}/g
export const hasTemplateMarkers = (text: string) => /\{\{|\}\}/.test(text)

export function copyTemplateVariables(...texts: string[]) {
  return [...new Set(texts.flatMap(text => Array.from(text.matchAll(placeholder), match => match[1])))]
}

export function renderCopyTemplate(text: string, values: Record<string, string>) {
  return text.replace(placeholder, (token, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key].trim() || token : token)
}

export const copyTemplateSchema = z.object({
  kind: copyTemplateKind,
  title: z.string().trim().min(1).max(193).regex(/^[^\r\n\u0000]+$/),
  body: z.string().trim().min(1).max(20_000),
}).strict().refine(value => value.kind !== "whatsapp" || value.body.length <= 1024)

export type CopyTemplateDraft = z.infer<typeof copyTemplateSchema>

export const copyTestSchema = z.object({
  copy_id: z.string().uuid(),
  lead_id: z.string().uuid(),
  draft: copyTemplateSchema,
}).strict().refine(value => !hasTemplateMarkers(`${value.draft.title}\n${value.draft.body}`) &&
  (value.draft.kind !== "whatsapp" || value.draft.body.length <= 1017))