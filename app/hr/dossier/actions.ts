'use server'

import { z } from 'zod'
import { hasPeopleDemoCookie } from '../live-request'
import { createClient } from '@/lib/supabase/server'
import { scope, type Scope, dossier, label, uuid, fieldKind, documentKind, scalar, maxPdfBytes } from './contract'
import { personalDetails, personalDetailsResult } from './personal-details-contract'

// Never forward a client-selected RPC name. SQL repeats authorization for direct API callers.
async function request(s: Scope, name: string, args: Record<string, unknown>) {
  if (await hasPeopleDemoCookie()) throw new Error('Unavailable')
  const db = await createClient(true)
  const { data, error } = await db.auth.getUser()
  if (error || data.user?.id !== s.actor) throw new Error('Unavailable')
  const response = await db.rpc(name, { p_site: s.site, p_employee: s.employee, ...args })
  if (response.error) throw new Error('Unavailable')
  return response.data
}

export async function openDossier(context: unknown) {
  try { return dossier.parse(await request(scope.parse(context), 'hr_dossier_open', {})) }
  catch { return null }
}

export async function openPersonalDetails(context: unknown) {
  try { return personalDetailsResult.parse(await request(scope.parse(context), 'hr_employee_personal_details', {})) }
  catch { return null }
}

export async function savePersonalDetails(context: unknown, input: unknown) {
  try {
    const details = personalDetails.parse(input)
    await request(scope.parse(context), 'hr_save_employee_personal_details', {
      p_email: details.email, p_phone: details.phone, p_birth_date: details.birth_date,
      p_address: details.address, p_emergency_name: details.emergency_name, p_emergency_phone: details.emergency_phone,
    })
    return true
  } catch { return false }
}

export async function defineField(context: unknown, input: unknown) {
  try {
    const v = z.object({ label, purpose: z.string().trim().min(1).max(200), kind: fieldKind }).strict().parse(input)
    await request(scope.parse(context), 'hr_define_field', { p_label: v.label, p_purpose: v.purpose, p_kind: v.kind })
    return true
  } catch { return false }
}

export async function saveField(context: unknown, input: unknown) {
  try {
    const v = z.object({ field: uuid, value: scalar }).strict().parse(input)
    await request(scope.parse(context), 'hr_set_field', { p_field: v.field, p_value: v.value })
    return true
  } catch { return false }
}

export async function attachPdf(context: unknown, form: FormData) {
  try {
    const s = scope.parse(context)
    const kind = documentKind.parse(form.get('kind')), title = label.parse(form.get('label'))
    const date = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)])
    const from = date.parse(form.get('from')), until = date.parse(form.get('until'))
    const file = form.get('file')
    if (!(file instanceof File) || file.size > maxPdfBytes || file.size < 16 || file.type !== 'application/pdf' || (from && until && until < from)) return false
    const bytes = Buffer.from(await file.arrayBuffer())
    if (!bytes.subarray(0,5).equals(Buffer.from('%PDF-')) || !bytes.subarray(-32).includes(Buffer.from('%%EOF'))) return false
    await request(s, 'hr_attach_pdf', { p_kind: kind, p_label: title, p_from: from || null, p_until: until || null, p_pdf: bytes.toString('base64') })
    return true
  } catch { return false }
}
