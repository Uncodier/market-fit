# Attendance tools for the instance assistant and Gear

The two consumers share the [same eight function contracts](../app/attendance/assistant-tools.ts)
under `POST /api/attendance/assistant/<function-name>`. This is a local backend,
not an installed integration with the remote instance assistant or WhatsApp.

## Registration and private transport

1. Leave both external registries **off** until approval and a separate end-to-end
   check for each surface. `registrationCandidates('instance' | 'gear')` returns
   no descriptors unless the corresponding server setting is exactly `true`:
   `ATTENDANCE_INSTANCE_TOOLS_ENABLED` or `ATTENDANCE_GEAR_TOOLS_ENABLED`.
   These flags authorize discovery, not an actor or a database write. They do
   not install tools in a remote service or disable the personal clock.
2. A reviewed runtime adapter must register only `type` and `function` with its
   model. Invoke the server-only `callRegisteredAttendanceTool` adapter with
   private verified session context. It uses `NEXT_PUBLIC_APP_URL` (an HTTPS
   origin configured by the operator) and POSTs the arguments object as JSON (8 KiB streaming limit) **only** to
   the descriptor's fixed path on the configured HTTPS application origin. Do
   not follow redirects or let a tool call choose a URL, credential or headers.
3. Bind the conversation to the verified user out of band. Gear must verify
   inbound business-channel events and bind the delegated session; a number,
   forwarded sign, display name or instance ID is not identity. Use the bound
   user's Supabase access token in the Authorization bearer header, not a
   service secret. With no Authorization header, a same-origin browser may
   use its verified account cookie. Invalid bearer credentials cannot fall
   back to cookies. Do not put tokens, headers or sensitive user messages in
   model input, traces, logs or analytics.
4. If the adapter has a current printed-sign reference from a private scan,
   attach it as `X-Attendance-Sign` outside the model arguments. Do not accept
   model-provided signs or reuse another actor's scan. Without scan context,
   direct the user to the sign on the branch wall. The sign is not proof of
   identity or presence. No live assertion or fallback is supported here.

## What a result means

- `employee_begin_signup` directs identity verification to the private web
  flow. Enrollment is not a punch. `employee_complete_signup` uses a resolved
  sign and the DB claim policy for cookie-authenticated web enrollment. A
  delegated conversation continues enrollment on the personal clock: a bearer
  token does not attest to submission through a verified WhatsApp channel. `employee_get_my_status`
  returns just the caller's enrollment state or `null`; no membership required.
- `attendance_resolve_scan` and `attendance_prepare_punch` use the authorized
  scan RPC, returning the branch and the server's proposed action, not evidence.
  `attendance_confirm_punch` **does not call a punch RPC**. Its `web_required`
  response opens `/clock` on the trusted application origin. The employee scans
  the current sign, authenticates in their browser and explicitly confirms
  using the supported branch policy there. This is a new authenticated web
  action, not a portable authorization link or a session shared through chat.
  Verify completion by reading personal receipts; do not infer success from
  a link, device claim, tool call, timeout or preview.
- `attendance_get_my_summary` requires active enrollment and returns up to
  100 personal receipts and 200 personal correction statuses, not salary,
  dossier fields, HR review text or inferred hours. `attendance_request_correction`
  sends a proposed change with a stable request UUID to the correction RPC;
  it cannot approve changes. Choose a non-sensitive fixed reason, or use
  the private web form for free text. Empty results do not establish absence.

Before enabling either external runtime, test two distinct employees (including
an attendance-only account), rejected identities, replayed corrections and
an unsuccessful web punch. Check the actual runtime's telemetry redaction and
that credentials and scan context are not present in tool transcripts. A local
Jest run does not validate channel linking, remote registration or delivery.

Local regressions: `npm test -- --runInBand __tests__/attendance/assistant-tools.test.ts __tests__/inventory/api-auth.test.ts`.
See also [enrollment RPCs](ATTENDANCE_PEOPLE_API.md) and the [clock API](ATTENDANCE_CLOCK_API.md).
