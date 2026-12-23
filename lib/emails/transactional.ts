import "server-only"
import { randomUUID } from "node:crypto"
import { configuredApiUrl } from "@/lib/http/api-proxy-security"

export type MailContext = { siteId: string; documentId: string; actorId: string | null }

type Message = {
  context: MailContext
  kind: "orders" | "sales" | "bills" | "quotations" | "booking"
  to: string[]
  subject: string
  html: string
  text?: string
  attachments: { filename: string; content: string; type: string; disposition: string }[]
}

type SendResult = { success: true; emailStatus: "processing" } | {
  error: string
  emailStatus: "not_sent" | "unconfirmed" | "too_large" | "busy"
}

async function reportAccessIssue(reason: "configuration" | "authentication", status?: number) {
  const { checkRateLimit } = await import("@/lib/redis/control-plane")
  const gate = await checkRateLimit(`web-mail:alert:${reason}`, {
    limit: 1, windowSeconds: 900, failureMode: "open",
  }).catch(() => null)
  if (!gate || gate.allowed) console.error("Transactional email unavailable", { reason, status })
}

export async function sendTransactionalEmail(message: Message): Promise<SendResult> {
  const operationId = randomUUID()
  const diagnostic = { kind: message.kind, operationId }
  const notSent = { emailStatus: "not_sent", error: "We couldn't send the email. Please contact support." } as const
  const tooLarge = { emailStatus: "too_large", error: "The attachment is too large to email." } as const
  const target = configuredApiUrl(null, "/api/internal/transactional-email")
  const key = (process.env.TRANSACTIONAL_EMAIL_SERVICE_KEY ?? process.env.SERVICE_API_KEY)?.trim()
  if (!target || !key) {
    await reportAccessIssue("configuration")
    return notSent
  }
  // One operation per deliberate send. Never retry an uncertain delivery automatically.
  const body = JSON.stringify({ ...message, operationId })
  if (Buffer.byteLength(body) > 4_300_000 || message.attachments.some(file => file.content.length > 4_000_000)) {
    return tooLarge
  }
  let status: number | undefined
  try {
    const response = await fetch(target, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12_000),
      headers: { "content-type": "application/json", "x-api-key": key }, body,
    })
    status = response.status
    if (status === 202) {
      const receipt = await response.json()
      if (receipt?.success === true && receipt.queued === true && receipt.operationId === operationId) {
        return { success: true, emailStatus: "processing" }
      }
    }
    if (status === 401 || status === 403) {
      await reportAccessIssue("authentication", status)
      return notSent
    }
    if (status === 409) return { emailStatus: "busy", error: "An email request already exists." }
    console.error("Transactional email not confirmed", { ...diagnostic, status })
    // Only classify rejections known to happen before dispatch in the internal API.
    if (status === 413) return tooLarge
    if ([400, 415, 429].includes(status)) return notSent
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timeout"
      : status === 202 ? "invalid_confirmation" : "transport"
    console.error("Transactional email not confirmed", { ...diagnostic, status, reason })
  }
  return {
    emailStatus: "unconfirmed",
    error: "Email status is pending.",
  }
}
