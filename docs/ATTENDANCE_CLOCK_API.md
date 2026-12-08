# Branch attendance clock API

Local implementation. Apply `20261205020000_attendance_people.sql` before
`20261205021000_attendance_clock.sql`, only after target review and explicit
approval. The clock uses the same employee and branch assignments as enrollment.
No workspace seat or service-role client is needed for personal attendance.

Import these Server Actions from `app/attendance/clock-actions.ts`. Each takes
one object and returns `{ data, error }`. A non-null error is **not** a receipt.
Action inputs and RPC responses are validated. The corresponding authenticated
PostgreSQL RPC repeats authorization and checks the tenant and assignment under
database locks before writing; clients do not supply an employee or actor ID.

| Action | Input | Successful result (`data`) |
| --- | --- | --- |
| `configureAttendanceSign` | `siteId, locationId, latitude, longitude, radiusMeters, maxAccuracyMeters, timeZone` | New UUID `token`, `locationId`, integer `version`. Replaces any previous sign. |
| `getAttendanceSign` | `siteId, locationId` | `{enabled:false}` or `{enabled:true, token, locationId, version, latitude, longitude, radiusMeters, maxAccuracyMeters, timeZone}` for reprinting. |
| `revokeAttendanceSign` | `siteId, locationId` | `true`; revocation does not delete historical policy versions. |
| `scanAttendanceSign` | `token` | Branch name, site/location IDs, zone, version, radius/accuracy limits, `eligible` and explicit `nextAction` (`in`, `out`, or null). No write. |
| `punchAttendance` | `token, version, requestId, action, latitude, longitude, accuracyMeters, capturedAt` | Confirmed receipt with `id, siteId, locationId, employeeId, action, recordedAt, timeZone, version, status`. |
| `getAttendanceReceipts` | `siteId` | Caller's latest 100 original receipts, newest first. |
| `listAttendancePunches` | `siteId, locationId?`, inclusive `from`, exclusive `to` | Admin-only original punches, ascending. Maximum 31 days; narrow the range if more than 2,000 rows. |
| `requestAttendanceCorrection` | `siteId, locationId, punchId?, action, proposedAt, reason, requestId` | Private pending review receipt. Omit `punchId` for a missing event; otherwise the original must belong to the requester and match branch and action. |
| `listAttendanceCorrections` | `siteId, scope` (`personal` or `admin`) | Up to 200 scoped requests; pending requests first, then newest first. |
| `reviewAttendanceCorrection` | `siteId, correctionId, decision` (`approved` or `rejected`), `reason` | Final review receipt. A different authorized site admin must decide; original punches do not change. |

The admin review screen uses `listCorrectionQueue` from `app/attendance/correction-queue-actions.ts`, not the capped personal-history feed. The database applies branch and status filters before pagination. Keep both fields of the returned cursor (`requestedAt` with its full precision and `id`); reset the cursor when either filter changes. The reviewer sees the employee, branch, original and proposed times with time zone and UTC offset. `pending_adjustment` means the change was linked to a closed payroll run for reconciliation; it is not an approved punch or evidence of payment.

In the personal clock, **Correct this receipt** retains its punch ID, action and attributed branch. **Add a missing punch** creates a separate request with no original punch. Neither operation changes the original record on submission.

**Capture and retry.** Use a fresh `navigator.geolocation` position on each
explicit confirmation (not a pin typed by the employee or chat assistant).
Send its timestamp as an ISO-8601 instant with offset. The database accepts
readings at most 60 seconds old, not in the future, and whose uncertainty fits
both the configured accuracy cap and the remaining distance to the perimeter.
The server assigns the punch timestamp. An active branch, nonarchived site,
current sign version, active employment/enrollment, and assigned branch are
all required. By default clock-out must close an open clock-in at the same branch. The
[workforce policy extension](ATTENDANCE_WORKFORCE_POLICIES.md) accepts explicit,
version-bound exceptions; scoped printed-sign confirmation also sends `ruleId`
and `previousId` from the scan, preserving nulls. Shifts
can span midnight. Sign modes never fall back automatically.

Generate a UUID request ID per intended punch; persist the ID, explicit action
and policy version on retry. A retry returns the existing receipt, not a second
punch. If a sign was revoked or employment changed, do not retry with a new ID
or infer success; check private receipts. Denied location or an uncertain
network result does not create an absence. Offer the correction path instead.

**Evidence boundary.** Static web attendance checks a device-reported position;
browser coordinates are not hardware-attested and can be spoofed. No raw
employee coordinates are stored in the clock tables. Avoid putting GPS, QR
tokens or personal receipts in application logs or analytics; inspect deployment
request-body logging and retention before enabling this workflow. A printed sign
is a branch reference, not an identity credential. These actions do not accept
live QR, biometric assertions or chat pins. An authorized remote checkout is a
separate operation, never a flag or fallback on a failed scan. Live confirmation
requires a separate verified factor flow; a caller-supplied flag is never proof.

Run `npm test -- --runInBand __tests__/attendance/clock-postgres.test.ts __tests__/attendance/clock-actions.test.ts`.
The database suite uses a disposable Unix-socket PostgreSQL cluster when the
local binaries are available (`LICENSE_TEST_PG_BIN` can identify the directory).