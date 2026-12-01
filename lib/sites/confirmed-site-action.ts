"use client"

/** Password-confirmed actions must never follow redirects or replay the request. */
export async function postConfirmedSiteAction(
  path: "/api/sites/archive" | "/api/sites/transfer-ownership" | "/api/sites/transfer-ownership/cancel",
  payload: { siteId: string; password: string; email?: string },
  fallback: string,
): Promise<object> {
  let response: Response
  let result: unknown
  try {
    response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    result = await response.json()
  } catch {
    throw new Error(fallback)
  }

  if (!result || typeof result !== "object") throw new Error(fallback)
  if ("error" in result && typeof result.error === "string" && result.error.trim()) {
    throw new Error(result.error)
  }
  if (!response.ok || !("success" in result) || result.success !== true) throw new Error(fallback)
  return result
}
