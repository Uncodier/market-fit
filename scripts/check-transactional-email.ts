import { configuredApiUrl } from "../lib/http/api-proxy-security"

// Run in the web server environment. Never print the configured origin, key or response body.
async function check() {
  const url = configuredApiUrl(null, "/api/internal/transactional-email")
  const key = (process.env.TRANSACTIONAL_EMAIL_SERVICE_KEY ?? process.env.SERVICE_API_KEY)?.trim()
  if (!url || !key) throw new Error("Mail endpoint or credential missing")
  const response = await fetch(url, { method: "GET", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(8000), headers: { "x-api-key": key } })
  console.log("Transactional mail readiness HTTP status:", response.status)
  if (response.status !== 200 || (await response.json())?.ready !== true) throw new Error("Not ready")
  console.log("Mail endpoint accepts this service credential and can access the queue. No email sent.")
}

check().catch(() => {
  console.error("Mail readiness check failed. Check service authentication, endpoint, configuration and migration.")
  process.exitCode = 1
})