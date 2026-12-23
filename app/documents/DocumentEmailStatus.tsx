"use client"

import { useEffect, useState } from "react"
import { useLocalization } from "@/app/context/LocalizationContext"
import { createClient } from "@/lib/supabase/client"
import type { DocumentEmailI18nPrefix } from "./send-document-email"

type Props = { documentId: string; kind: DocumentEmailI18nPrefix }
type State = "pending" | "sent" | "delivered" | "failed" | "review" | "invalidAddress" | "unconfirmed"

export function DocumentEmailStatus(props: Props) {
  return /^[\da-f-]{36}$/i.test(props.documentId) ? <Receipt key={props.documentId} {...props} /> : null
}

function Receipt({ documentId, kind }: Props) {
  const { t } = useLocalization()
  const [state, setState] = useState<State | null>(null)
  useEffect(() => {
    let generation = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | undefined
    let previous: string | undefined
    let waitingSince = 0
    const refresh = async () => {
      clearTimeout(timer)
      controller?.abort()
      const request = ++generation
      if (document.hidden) return
      controller = new AbortController()
      let delay = 0
      try {
        const { data, error } = await createClient().from("web_email_jobs")
          .select("state,created_at,invalid_address").eq("document_id", documentId).eq("kind", kind)
          .order("created_at", { ascending: false }).limit(1).abortSignal(controller.signal).maybeSingle()
        if (request !== generation) return
        if (error) throw new Error("Receipt unavailable")
        if (waitingSince && (!data || previous === data.created_at || Date.parse(data.created_at) < waitingSince - 60_000)) {
          if (Date.now() - waitingSince < 900_000) delay = 10_000
          else setState("review")
        } else {
          waitingSince = 0
          previous = data?.created_at
          setState(data?.invalid_address ? "invalidAddress" : data?.state ?? null)
          if (data && ["pending", "sent", "review"].includes(data.state)) {
            const age = Date.now() - Date.parse(data.created_at)
            if (age < 1_200_000) delay = age < 15_000 ? 3000 : age < 120_000 ? 15_000 : 60_000
          }
        }
      } catch {
        if (request !== generation) return
        if (waitingSince) setState("unconfirmed")
        delay = 60_000
      }
      if (delay) timer = setTimeout(refresh, delay)
    }
    const onSend = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (detail?.documentId !== documentId) return
      waitingSince = detail.status === "busy" ? 0 : Date.now()
      setState(detail.status === "processing" ? "pending" : "unconfirmed")
      void refresh()
    }
    window.addEventListener("document-email-update", onSend)
    document.addEventListener("visibilitychange", refresh)
    void refresh()
    return () => {
      ++generation
      clearTimeout(timer)
      controller?.abort()
      window.removeEventListener("document-email-update", onSend)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [documentId, kind])
  if (!state) return null
  const failed = state === "failed" || state === "invalidAddress"
  return <p role="status" className={`px-4 py-2 text-sm ${failed ? "text-destructive" : "text-muted-foreground"}`}>
    {t(`documents.email.${state}`)}
  </p>
}