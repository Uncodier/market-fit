import { toast } from "sonner"

type SendResponse = {
  success?: boolean
  error?: string
  emailStatus?: "not_sent" | "unconfirmed" | "too_large" | "processing" | "busy"
}

/** A lost Server Action response is just as uncertain as a lost provider response. */
export async function withDocumentEmailFeedback<T extends SendResponse>(
  send: Promise<T>, t: (key: string) => string, documentId: string,
): Promise<T | null> {
  const result = await send.catch(() => null)
  if (!result || result.emailStatus === "unconfirmed" || result.emailStatus === "busy" || result.emailStatus === "processing") {
    const status = result?.emailStatus ?? "unconfirmed"
    window.dispatchEvent(new CustomEvent("document-email-update", { detail: { documentId, status } }))
    if (status === "processing" && result?.success === true) {
      toast.success(t("documents.email.processing"), { id: `mail:${documentId}` })
      return result
    }
  } else if (result.emailStatus === "too_large") {
    toast.error(t("documents.email.tooLarge"))
  } else if (result.emailStatus === "not_sent") {
    toast.error(t("documents.email.notSent"))
  } else {
    // Preserve actionable document validation errors, such as a missing address.
    toast.error(result.error || t("documents.email.notSent"))
  }
  return null
}