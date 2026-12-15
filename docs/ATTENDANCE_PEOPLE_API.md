# Attendance enrollment and employment API

`20261205020000_attendance_people.sql` is a local, forward-only migration. Attendance is not a workspace membership, Team invitation, Stripe product or payroll entry. Use a **user-scoped** client with the signed-in user's session for all public RPCs below. A site or employee UUID is a lookup key, not authorization.

## Employee flow

- `attendance_request_enrollment(p_site_id, p_location_id, p_display_name, p_channel)` returns the stable profile ID after claiming a verified employer invitation or registering a pending application. A channel (`web` or `whatsapp`) records the submission source; it never verifies a phone number or authorizes a punch. Read branch context from the validated sign for a scan. Repeated scans do not reactivate rejected or terminated accounts. Never supply an email or user ID as claim evidence: the RPC checks `auth.users` for the signed-in account's current verified mailbox.
- `attendance_my_status(p_site_id)` returns the caller's private status or `null`. `pendingReason` is `review`, `verification`, `capacity` or `unclaimed`; approval and punches are separate operations. Private decisions are readable through `attendance_enrollment_events`. Applicants have no directory access. The base profile table is intentionally admin-only. Use the separate `attendance_my_sites()` personal projection for the site selector.
- A pending capacity request may be retried at the sign or by HR. First eligible activation wins the site lock. An unclaimed HR profile does not consume capacity. An unapproved application without corporate or employer evidence does not represent employment. A transferred/recycled mailbox cannot take over a profile already claimed by another account. HR reviews ambiguous matches rather than matching display names or unverified handles.

## Employer flow

Only active site owners/admins can manage employment. These are conservative pilot permissions; reporting lines grant no access.

| RPC | Behavior |
| --- | --- |
| `attendance_provision_employee(p_site_id,p_display_name,p_email,p_location_id,p_enable_attendance DEFAULT true)` | Create a stable profile, optionally prearrange a verified email claim. Supplying a branch and email with `p_enable_attendance=true` authorizes admission on claim, subject to capacity. Pass `false` for HR-only imports; never silently authorize activation from a roster. No email is sent by this RPC. HR shares the branch entry instructions through its established private channel. |
| `attendance_decide_enrollment(p_employee_id,p_decision,p_location_id,p_reason)` | `active` requires a claimed identity and current branch. `verify`, `rejected` and `deactivated` record a reason and actor. Deactivating attendance alone does not end employment or earnings. An undated `terminated` decision is rejected. |
| `attendance_terminate_employment(p_employee_id,p_last_day,p_reason)` | Record the explicit inclusive final employment day, actor and reason. Deactivate employment and attendance atomically; never change a closed statement. HR can also reconcile an undated legacy termination once. [Payroll cutoffs and limitations](ATTENDANCE_PAYROLL.md#termination-and-prior-wages). |
| `attendance_assign_location` / `attendance_remove_location` `(p_employee_id,p_location_id)` | Add/remove a secondary assignment. Reassign the primary branch through a new approval; it cannot be removed while primary. |
| `attendance_set_manager(p_employee_id,p_manager_id,p_effective_date,p_reason)` | Append a current/future effective reporting line (nullable manager). Reject cross-site, self and concurrent/future cycles. Previous intervals remain intact. |
| `attendance_update_directory(p_employee_id,p_display_name,p_employee_number,p_job_title,p_department)` | Update directory fields on an active employment profile. Do not put compensation, documents, contact details or sensitive custom fields here. |
| `attendance_directory(p_site_id,p_search,p_offset,p_limit)` | Search active employment with bounded pages. `manager_id` is effective today. `needs_reassignment` flags departed managers; it does not pick their replacements. |
| `attendance_org_directory(p_site_id,p_search,p_department,p_status,p_offset,p_limit)` | The organization chart filters by employment status (`active`, `terminated`, or `all`), exact department and search before pagination. Attendance enrollment is not employment status. Pending applicants without employment are excluded. |
| `attendance_org_departments(p_site_id)` | Return distinct department names for the authorized site's directory, independently of the currently visible page. Both organization chart reads require `20261205030400_attendance_org_directory.sql`. |
| `attendance_capacity_summary(p_site_id)` | Report pilot included allowance, active attendance-only workers, actual excess (`additional`) and authorized maximum. Workspace licenses are derived using `site_user_has_effective_access`. Plan/seat changes can change this projection; no purchases, terminations, billing events or Team mutations are implied. |
| `attendance_set_capacity(p_site_id,p_additional)` | Only the primary billing owner can explicitly authorize a new maximum. Cannot lower below current actual excess. |

### Corporate domains: fail closed

A manual Settings entry, `allowed_domains` record or an applicant's mailbox alone does not prove control of an employer domain. The default is **no proofs and no enabled branches**. Before a pilot, a trusted operator must independently verify DNS ownership and exclusive corporate use, reject public/shared mailbox providers, and retain a verification reference and expiry in the private `domain_proofs` registry. A domain maps to at most one employer. Neither an admin's user-scoped client nor a service client has Data API access to this registry. There is no automated DNS verifier in this migration.

After verification, an admin opts a branch in with `attendance_set_domain_rule(p_site_id,p_domain,p_location_id,p_enabled)`. The exact verified mailbox domain, active branch, opt-in, unexpired proof and available capacity are checked at admission, including capacity retries. Disable the branch rule or revoke the proof to stop future automatic admissions; review existing employment separately.

## Local verification

Run `npm exec -- jest --runInBand --runTestsByPath __tests__/attendance/people-postgres.test.ts`. The suite creates a temporary socket-only PostgreSQL cluster; it accepts no database URL. Set `LICENSE_TEST_PG_BIN` to the directory containing local `initdb`, `pg_ctl` and `psql` if not using Homebrew PostgreSQL 17. Validate site access helpers, composite location keys, grants and Auth schema against the target before any separately approved rollout.
