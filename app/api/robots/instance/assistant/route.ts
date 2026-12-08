import { NextRequest, NextResponse } from "next/server"
import {
  decodeRequestBody,
  readLimitedRequestBody,
  RequestBodyTooLargeError,
} from "@/lib/http/read-limited-request-body"
import {
  timingSafeEqual,
} from "node:crypto"
import { requireSiteAccess } from "@/lib/auth/api-site-access"
import { checkInstanceParent } from "@/lib/robots/inherited-instance-access.server"
import { isSameOriginApiRequest } from "@/lib/http/api-proxy-security"
import { isRobotConnectorId } from '@/lib/navigation/robot-connector-hint'
import {
  strengthenImprentaAssistantPayload,
  ImprentaContractValidationError,
  type ImprentaNodeSnapshot,
} from "./imprenta-contract"
import { PublishContractValidationError, resolveImplicitPublishDestinations } from "./publish-contract"
import {
  acquireOperationLeaseResult,
  releaseLeasesWithStream,
  type OperationLease,
} from "@/lib/redis/operation-lease"

const ASSISTANT_PATH = "/api/robots/instance/assistant"
const MAX_BODY_BYTES = 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 60_000
// Leave room for the API's 750-second terminal event and proxy overhead.
export const maxDuration = 800
const EXECUTION_LEASE_MS = maxDuration * 1000 + 15_000
const RESPONSE_BUDGET_MS = maxDuration * 1000 - 10_000

// Minted only before forwarding. Never copy this header from the upstream response.
function sessionRequired() {
  return NextResponse.json({ success: false, execution_started: false, error: {
    code: 'ASSISTANT_SESSION_REQUIRED', message: 'Please sign in again to use the assistant',
  } }, { status: 401, headers: { 'x-assistant-not-started': '1', 'cache-control': 'no-store' } })
}

function admissionError(status: "contended" | "unavailable", global = false) {
  const unavailable = status === "unavailable"
  return NextResponse.json({
    success: false,
    execution_started: false,
    error: {
      code: unavailable ? "ASSISTANT_ADMISSION_UNAVAILABLE"
        : global ? "ASSISTANT_CAPACITY_FULL" : "ASSISTANT_EXECUTION_BUSY",
      message: unavailable ? "Assistant request admission is temporarily unavailable. Your command was not started."
        : global ? "Assistant capacity is temporarily full. Your command was not started."
          : "This assistant execution is already in progress. Your new command was not started.",
    },
  }, { status: unavailable || global ? 503 : 409, headers: { "Retry-After": "5", "x-assistant-not-started": "1" } })
}

function hasValidServiceApiKey(request: Request): boolean {
  const provided = request.headers.get("x-api-key")?.trim()
  const expected = process.env.SERVICE_API_KEY?.trim()
  if (!provided || !expected) return false
  const providedBytes = Buffer.from(provided)
  const expectedBytes = Buffer.from(expected)
  return (
    providedBytes.length === expectedBytes.length &&
    timingSafeEqual(providedBytes, expectedBytes)
  )
}

function getServerApiUrl(): string {
  const value = (
    process.env.API_SERVER_URL ||
    process.env.NEXT_PUBLIC_API_SERVER_URL ||
    ""
  ).trim()

  if (!value) return ""

  const withProtocol = /^https?:\/\//i.test(value)
    ? value
    : `${/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|$)/i.test(value) ? "http" : "https"}://${value}`

  return withProtocol.replace(/\/+$/, "")
}

export async function POST(request: NextRequest) {
  const serviceRequest = hasValidServiceApiKey(request)
  if (!isSameOriginApiRequest(request) || (!serviceRequest && !request.headers.get("origin"))) {
    return NextResponse.json({ success: false, execution_started: false, error: { code: "ORIGIN_DENIED" } }, { status: 403 })
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ success: false, execution_started: false, error: { code: "JSON_REQUIRED" } }, { status: 415 })
  }
  const deadline = Date.now() + RESPONSE_BUDGET_MS
  const leases: OperationLease[] = []
  let forwarded = false
  let upstreamController: AbortController | undefined
  let detachDisconnect: (() => void) | undefined
  const apiServerUrl = getServerApiUrl()

  if (!apiServerUrl) {
    return NextResponse.json(
      {
        success: false,
        execution_started: false,
        error: { message: "API_SERVER_URL is not configured" },
      },
      { status: 503 }
    )
  }

  const targetUrl = new URL(ASSISTANT_PATH, `${apiServerUrl}/`)
  if (targetUrl.origin === request.nextUrl.origin) {
    return NextResponse.json(
      {
        success: false,
        execution_started: false,
        error: { message: "API_SERVER_URL points to the web application instead of the API server" },
      },
      { status: 503 }
    )
  }

  try {
    const body = await readLimitedRequestBody(request, MAX_BODY_BYTES)
    let parsedBody: Record<string, unknown>
    try {
      parsedBody = JSON.parse(decodeRequestBody(body))
    } catch {
      return NextResponse.json(
        { success: false, error: { message: "Invalid JSON payload" } },
        { status: 400 }
      )
    }
    const siteId =
      typeof parsedBody.site_id === "string" ? parsedBody.site_id : ""
    if (!siteId) {
      return NextResponse.json(
        { success: false, error: { message: "site_id is required" } },
        { status: 400 }
      )
    }
    let verifiedUserAuthorization: string | null = null
    if (parsedBody.connector_id_hint !== undefined && (!isRobotConnectorId(parsedBody.connector_id_hint) ||
      !isRobotConnectorId(parsedBody.instance_id) || parsedBody.instance_node_id !== undefined || serviceRequest)) {
      return NextResponse.json({ error: { message: 'Invalid connector selection for this conversation' } }, { status: 400 })
    }
    // Older assistant APIs discard unknown fields. Never send a linked turn to
    // that endpoint: an API without the scoped route must reject it, not widen it.
    if (parsedBody.connector_id_hint !== undefined) targetUrl.pathname = `${ASSISTANT_PATH}/connector`
    if (!serviceRequest) {
      const access = await requireSiteAccess(request, siteId)
      if (access.error) return access.error.status === 401 ? sessionRequired() : access.error
      parsedBody.user_id = access.userId
      const { data: { session }, error: sessionError } = await access.supabase.auth.getSession()
      if (sessionError || !session?.access_token || session.user?.id !== access.userId) {
        return sessionRequired()
      }
      verifiedUserAuthorization = `Bearer ${session.access_token}`
      if (typeof parsedBody.message === "string" && /^import reviewed skill:/i.test(parsedBody.message.trim())) {
        if (access.role !== "owner" && access.role !== "admin") {
          return NextResponse.json({ error: { message: "Site manager access required to import skills" } }, { status: 403 })
        }
      }

      const nodeId =
        typeof parsedBody.instance_node_id === "string"
          ? parsedBody.instance_node_id
          : ""
      let targetInstance = parsedBody.instance_id
      if (nodeId) {
        const { data: node, error: nodeError } = await access.supabase
          .from("instance_nodes")
          .select("id, instance_id, site_id, type, prompt, settings, updated_at")
          .eq("id", nodeId)
          .eq("site_id", siteId)
          .maybeSingle()
        if (nodeError || !node) {
          return NextResponse.json(
            { success: false, error: { message: "Imprenta node not found" } },
            { status: 404 }
          )
        }
        if (
          typeof parsedBody.instance_id === "string"
          && parsedBody.instance_id !== node.instance_id
        ) {
          return NextResponse.json(
            { success: false, error: { message: "Node does not belong to the requested instance" } },
            { status: 409 }
          )
        }
        targetInstance = node.instance_id
        parsedBody = strengthenImprentaAssistantPayload(
          parsedBody,
          await resolveImplicitPublishDestinations(node as ImprentaNodeSnapshot, access.supabase)
        )
      }
      if ((nodeId || targetInstance != null) && (typeof targetInstance !== "string" || !targetInstance ||
        !await checkInstanceParent(access.supabase, targetInstance, siteId))) {
        return NextResponse.json({ success: false, execution_started: false,
          error: { message: "You do not have permission to run this instance" } }, { status: 403 })
      }
    } else {
      parsedBody = strengthenImprentaAssistantPayload(parsedBody)
    }

    const executionId =
      (typeof parsedBody.instance_node_id === "string"
        && parsedBody.instance_node_id)
      || (typeof parsedBody.instance_id === "string" && parsedBody.instance_id)
      || siteId
    if (request.signal.aborted || Date.now() >= deadline) {
      throw new DOMException("Request admission timed out or disconnected", "AbortError")
    }
    const executionAdmission = await acquireOperationLeaseResult(
      "assistant-execution",
      executionId,
      EXECUTION_LEASE_MS,
      1,
      { renewAutomatically: false },
    )
    if (executionAdmission.status !== "acquired") return admissionError(executionAdmission.status)
    const executionLease = executionAdmission.lease
    leases.push(executionLease)

    const globalAdmission = await acquireOperationLeaseResult(
      "assistant-execution-global",
      "global",
      EXECUTION_LEASE_MS,
      8,
      { renewAutomatically: false },
    )
    if (globalAdmission.status !== "acquired") {
      await executionLease.release()
      leases.length = 0
      return admissionError(globalAdmission.status, true)
    }
    leases.push(globalAdmission.lease)

    const headers = new Headers()
    for (const name of ["authorization", "content-type", "accept", "x-api-key"]) {
      const value = request.headers.get(name)
      if (value) headers.set(name, value)
    }

    if (verifiedUserAuthorization) {
      headers.delete("x-api-key")
      headers.set("authorization", verifiedUserAuthorization)
    }

    const controller = new AbortController()
    upstreamController = controller
    const onDisconnect = () => controller.abort()
    request.signal.addEventListener("abort", onDisconnect, { once: true })
    detachDisconnect = () => request.signal.removeEventListener("abort", onDisconnect)
    if (request.signal.aborted) throw new DOMException("Request disconnected", "AbortError")
    const timeout = setTimeout(() => controller.abort(), Math.max(1, Math.min(UPSTREAM_TIMEOUT_MS, deadline - Date.now())))
    let response: Response
    try {
      forwarded = true
      response = await fetch(targetUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(parsedBody),
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timeout)
    }

    const responseHeaders = new Headers()
    for (const name of ["content-type", "cache-control", "x-workflow-run-id", "x-assistant-stream-version", "retry-after"]) {
      const value = response.headers.get(name)
      if (value) responseHeaders.set(name, value)
    }

    return new Response(releaseLeasesWithStream(response.body, leases, {
      signal: request.signal,
      maxDurationMs: Math.max(1, deadline - Date.now()),
      onClose: () => {
        detachDisconnect?.()
        controller.abort()
      },
    }), {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    })
  } catch (error) {
    detachDisconnect?.()
    upstreamController?.abort()
    await Promise.allSettled(leases.map((lease) => lease.release()))
    if (error instanceof ImprentaContractValidationError || error instanceof PublishContractValidationError) {
      return NextResponse.json({
        success: false,
        execution_started: false,
        error: { message: error.message },
      }, { status: error.status })
    }
    if (error instanceof RequestBodyTooLargeError) {
      return NextResponse.json(
        {
          success: false,
          error: { message: error.message },
        },
        { status: error.status }
      )
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      return NextResponse.json(
        {
          success: false,
          ...(!forwarded && { execution_started: false }),
          error: { message: "The API server request timed out" },
        },
        { status: 504 }
      )
    }
    console.error("Failed to proxy assistant request to API server:", error)
    return NextResponse.json(
      {
        success: false,
        ...(!forwarded && { execution_started: false }),
        error: { message: "Failed to reach the API server" },
      },
      { status: 502 }
    )
  }
}
