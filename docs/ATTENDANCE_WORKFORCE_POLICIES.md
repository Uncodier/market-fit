# Workforce attendance policies

The default remains a printed-sign clock-in at an active assigned branch and a fresh on-site checkout at the same branch. No live-display preview confirms time. No GPS failure, network failure, stale confirmation or overnight boundary closes a shift automatically. Use the existing independently reviewed correction process for missing evidence.

## Configure and use a policy

In **Attendance settings** (`/attendance/settings`), an unrestricted site owner/admin can configure the site default, select an exact (case-sensitive) department name, or select a branch. The most specific **complete rule** wins: opening branch over current department over site default over strict. Entry uses the scanned branch; exit uses the opening branch, never the destination’s more permissive rule. Remove an override to inherit again. Each explicit save creates a new immutable version; conflicting saves must reload.

- **Entry:** fresh printed-sign location check at any assigned branch or only the assigned primary branch.
- **Same-branch checkout:** fresh location check at the entry branch.
- **Rotating staff:** an employee may instead scan another current assigned branch’s printed sign. The destination’s current sign version, radius, uncertainty and freshness checks all apply. Both branches must still be active and assigned.
- **Field staff:** enable remote checkout and choose primary-branch entry for a field workforce. For a shift opened from the employee’s base, `/clock` → active employment offers **Confirm remote checkout**. It records the actual current server time, **without requesting GPS or claiming on-site presence**. The employee may still scan at the entry branch instead. There is no remote clock-in, assistant-only evidence, automatic fallback, or backdating.

Extended checkout requires the same authenticated employee, a real opening receipt, the same effective authorized policy version at entry and exit, current employment and active enrollment. A missing-event correction can never authorize an exception. A changed rule, different effective department or revoked assignment can disable the exception. The employee can use same-branch checkout if still eligible or request a correction. The UI must display the rule and confirm the intended action; policy or shift changes after preview fail closed.

## Receipt attribution

`recordedAt` is server time after locking, never a client capture time. `locationId` attributes work to the opening branch. `scanLocationId`, `scanVersion` and receipt `timeZone` describe the actual static scan, including a rotating exit in another zone. A remote exit uses the opening zone, `scanLocationId=null`, `channel=remote_web` and `presenceResult=remote_authorized`. Original punches store the workforce version independently of the sign version; built-in strict defaults use a null workforce rule ID. Receipts keep the opening punch ID for audit and retry. No employee GPS coordinates are retained in these tables. A request ID cannot convert an entry into an exit. Check personal receipts before retrying uncertain requests.

The 21600 migration keeps timesheet approvals and exports attributed to the opening branch. A remote/rotating exit can only pair with its authorized original opening; if later corrections reorder the timeline, a different adjacent entry does not become payable automatically. The normal incident/review gates remain in force.

**Verification:** `npm test -- --runInBand __tests__/attendance/policy-postgres.test.ts __tests__/attendance/policy-ui.test.tsx`. Database verification uses a disposable socket-only PostgreSQL cluster. Review migrations `20261205021200_attendance_policy.sql` and `20261205021600_attendance_policy_timesheets.sql` before any target application. No remote application or deployment is implied.
