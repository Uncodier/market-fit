import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { canonicalCopyToken, copyTemplateVariables, hasTemplateMarkers, renderCopyTemplate } from '@/app/copywriting/template-model'
import type { CopywritingItem } from '@/app/copywriting/copywriting-model'

export type SelectedCopy = Pick<CopywritingItem, 'id' | 'content'>
type MergeLead = { mergeName?: string | null; email?: string | null; phone?: string | null; company?: { name?: string | null } | null }

function personalize(body: string, lead?: MergeLead | null, siteName?: string) {
  const name = lead?.mergeName?.trim() || ''
  const first = name.split(/\s+/)[0]
  const email = lead?.email || '', phone = lead?.phone || '', company = lead?.company?.name || ''
  const available = new Map(Object.entries({ 'lead.name': name, 'lead.first_name': first,
    'lead.email': email, 'lead.phone': phone, 'lead.company': company, 'site.name': siteName || '' }))
  return renderCopyTemplate(body, Object.fromEntries(copyTemplateVariables(body).map(token =>
    [token, available.get(canonicalCopyToken(token)) || ''])))
}

export function useCopyDraft({ textarea, setMessage, whatsapp, lead, siteName, scope, programmaticDraft }: {
  textarea: RefObject<HTMLTextAreaElement | null>; setMessage: (value: string) => void; whatsapp: boolean
  lead?: MergeLead | null; siteName?: string; scope: string; programmaticDraft?: string
}) {
  const [selection, select] = useState<{ copy: SelectedCopy; scope: string; raw: string; filled: string } | null>(null)
  const selected = selection?.scope === scope ? selection : null
  // The textarea is intentionally uncontrolled. Track only changes that affect the UI.
  const [flags, setFlags] = useState({ present: false, markers: false, exact: false })
  const track = useCallback((text: string, copy?: SelectedCopy) => {
    const next = { present: Boolean(text.trim()), markers: hasTemplateMarkers(text), exact: text.trim() === copy?.content.trim() }
    setFlags(last => last.present === next.present && last.markers === next.markers && last.exact === next.exact ? last : next)
  }, [])
  const previous = useRef({ whatsapp, scope })

  useLayoutEffect(() => {
    const before = previous.current
    previous.current = { scope, whatsapp }
    const node = textarea.current
    if (!node) return
    let next = node.value
    if (selected && before.scope === scope && before.whatsapp !== whatsapp) {
      // Restore the token spelling only if the personalized draft was not edited.
      // Never replace an operator's edits with the original copy on channel change.
      if (whatsapp && next === selected.filled) next = selected.raw
      if (!whatsapp) next = next === selected.raw ? selected.filled : personalize(next, lead, siteName)
      if (node.value !== next) {
        node.setRangeText(next, 0, node.value.length, 'end')
        setMessage(next)
      }
    }
    if (before.scope !== scope || (!next && selected)) select(null)
    track(next, selected?.copy)
  }, [whatsapp, scope, textarea, selected, setMessage, lead, siteName, programmaticDraft, track])

  const insert = (copy: SelectedCopy) => {
    const node = textarea.current
    if (!node) return
    const prefix = node.value.slice(0, node.selectionStart), suffix = node.value.slice(node.selectionEnd)
    const filled = personalize(copy.content, lead, siteName)
    node.setRangeText(whatsapp ? copy.content : filled, node.selectionStart, node.selectionEnd, 'end')
    select({ scope, copy, raw: prefix + copy.content + suffix, filled: prefix + filled + suffix })
    track(node.value, copy)
    setMessage(node.value)
    node.focus()
  }
  const change = useCallback((text: string) => { track(text, selected?.copy); if (!text) select(null) }, [track, selected])
  function restore() {
    const node = textarea.current
    if (!selected || !node || !whatsapp) return
    node.setSelectionRange(0, node.value.length)
    insert(selected.copy)
  }
  return { insert, restore, change, ...flags, copy: selected?.copy, unresolved: !whatsapp && flags.markers }
}