# Recruitment and Jobs: implementation and rollout

The [design](RECRUITMENT_AND_JOBS_DESIGN.md) describes the target, not a release.
The workspace requires the web changes and all non-optional database migrations below.
The optional assistant also requires the API checkout and assistant projection. No production rollout is implied.

## Walkthrough

1. Open **HR → Recruitment** (`/hr/recruitment`) for the overview. Use **View recruitment report** or **Reports → Recruitment report** (`/dashboard?tab=recruitment`) for workspace analytics.
   The HR launcher has five dedicated screens: `/hr/jobs`, `/hr/applications`,
   `/hr/candidates`, `/hr/interviews` and `/hr/offers`. All inherit Recruitment access.
   Open a job from the table or board at `/hr/jobs/[id]`. Overview, Applications,
   Candidates, Interviews, Offers and Analytics there refer only to that opening.
   Switching tabs, searching or clearing filters does not change the opening.
   The **Details** panel opens on **Summary**. Select **Job description** there
   to read the full text without leaving the current job view.
   The status bar sits beside the job tabs. Owners can publish, pause, reopen
   or unpublish when the current state permits it. Hiring fills the last position
   automatically; **Filled** is never a manual transition. The job header includes
   a public link and an actions menu. **Preview job** in demo and **View public job**
   in a live workspace open the candidate-facing job page in a new tab. Unpublished
   openings offer only a private description preview. Demo forms cannot submit.
   Collection tools appear only
   in the toolbar of the relevant list tabs, not in Overview or Analytics.
   The overview shortcuts and metrics open the relevant collection. Within a job,
   metrics switch tabs without leaving the opening. Select a name or submission
   to open `/hr/candidates/[id]?application=[submissionId]`, or select the opening
   title to go directly to its job. A candidate URL without a submission selects
   the newest visible one. **Activity** opens first. **Applications** lists visible
   submissions. **Offers** (owner only) and **CVs** let you switch applications
   without mixing their documents, actions or stages. **Contact** opens the mail
   client. For an approved offer, **Send offer** prepares an email draft; only
   confirm **Mark as sent externally** after sending it. Roles without candidate
   access retain their scoped review dialog.
   Regenerate the eight front-facing HR launcher icons with `node scripts/artwork/workforce-icons.cjs --hr`, leaving Employees and Candidates unchanged. Use `node scripts/artwork/workforce-icons.cjs --recruitment` for the six hiring icons (including the original Candidates design) and the separate report icon.
   The public `/jobs/[siteSlug]/[jobSlug]` route remains separate.
   The public directory and position pages reuse the Shop cover and commerce
   controls. Live pages use the neutral site artwork and only the published
   employer and role fields. Demo pages use local WebP crops of Unsplash's
   [meeting room](https://images.unsplash.com/photo-1497366811353-6870744d04b2)
   and [lounge](https://images.unsplash.com/photo-1524758631624-e2822e304c36).
   Separate paragraphs with a blank line. A heading followed by lines beginning
   with `- ` or `• ` renders as a list. HTML and external embeds remain plain text.
   An unrestricted workspace owner
   can delegate access to active members using **Access**. The private RPCs check
   the current membership, site, location restrictions, grants and opening on each request.
   The [demo](WORKFORCE_DEMO.md) uses the existing workforce and payroll fixtures;
   use the existing demo switch, open **Preview Jobs**, switch Applications between board and table, inspect an
   interview and compare accepted and hired offers. The demo does not post forms.
2. In **Settings**, choose a permanent slug, public employer name, introduction
   and approved privacy notice. Enable spontaneous submissions separately. Saving
   with publication selected makes the profile and eligible roles public.
3. **New job** creates a draft or an internal opening. Expand a title to check
   the description in the job detail. Edit draft, internal or unpublished jobs in **Edit job**.
   Resolve active offers before changing terms. Publication snapshots preserve
   the job title, location and description at submission. **Publish** opens intake; **Pause intake** removes the job
   from the open list but keeps the direct description. **Unpublish** removes it.
   Only the approved location label is public, never the branch ID or department.
4. Guests use `/jobs/[siteSlug]`, `/jobs/[siteSlug]/[jobSlug]`, its `/apply` form,
   or `/jobs/[siteSlug]/talent`. The [public form](../app/jobs/application-form.tsx)
   accepts plain text only. Receipt is on screen, not by email. Future contact
   is optional for a specific job and mandatory for the separate talent pool.
   Unverified emails do not merge profiles or grant employment claims. Only an
   identical retry can recover the same receipt. If the outcome is uncertain,
   the form freezes the submitted values for retry. Reloading starts a new request.
   Consenting guests get a private code for `/jobs/[siteSlug]/privacy`. It is
   valid for 30 days even after unpublishing. The code is never added to a URL;
   revocation does not cancel an application or change its original receipt.
5. Open a submission to review its resume and activity. For consenting candidates,
   **Record another application** reuses the profile with a new submission. The
   Candidates tab shows the latest visible submission per profile. Drag from
   Applied to Screening, or use explicit actions for other transitions. Interviews
   last 15–240 minutes and use browser time. The owner can choose a delegated
   interviewer. Cancel or reschedule before the start. Record feedback after the
   scheduled end. The app checks interview conflicts and existing meeting tasks
   in the current site. No candidate data is copied to commercial bookings. This
   is not two-way calendar synchronization: bookings created later are not blocked.
   Draft offers can be approved and marked sent externally. Owners can also
   record an already sent offer. Withdraw a pending version before revising it.
   Close an accepted offer with a reason if the candidate withdraws or the job fills.
6. **Confirm hire** after acceptance and on or after the start date (UTC). Link
   an active employee explicitly or create an HR-only profile. New employees get
   the opening's branch, department and job title and optionally a manager effective
   today. HR must independently verify and re-enter the candidate email. The normal
   verified mailbox claim reuses this employee ID without granting attendance.
   Ambiguous new matches are blocked. Internal moves preserve existing directory
   details: separately approve any reporting or branch change in Employees.
7. **Review new contract** opens [ContractForm](../app/hr/contracts/form.tsx) with
   the confirmed employee, start date, rate and rate unit. Check payroll currency,
   pay frequency and remaining terms. New assignments and source links commit
   together. **Link contract** accepts matching terms without another originating
   hire. Publish revisions in HR Contracts. Never rerun the hire.
   The employee links to the latest hire, the contract to its originating hire.

## Applications from agent conversations

Publish the employer portal and open at least one public job. After the
[agent jobs migration](../supabase/migrations/20261231011000_agent_job_openings.sql)
and the matching API and web releases, an administrator can open **Agents →
the saved agent → Tools → HR → Apply For Job**. Enable it for the agent assigned
to the desired Chat or Support text channel. New and existing agents default to off.

`apply_for_job.list` returns public titles, locations, slugs and a directory link.
`apply_for_job.apply` rechecks the selected slug and returns the direct form link,
not a submission receipt. The candidate submits on the existing Jobs form with
the current notice. Do not request resumes or consent in chat. This tool neither
reads applications nor needs the private HR assistant switches. Voice and third-party
job boards are not supported. Configure the API's existing `NEXT_PUBLIC_APP_URL`
to point to the web application serving Jobs.

## Delegation and retention

The owner selects openings and an inclusive UTC expiration date up to one year
out. Each member has one delegation per site. Recruiters manage intake, stages
and scheduling; managers review submissions and record stage decisions without
contact information; interviewers see their assigned appointments and submit
their own evaluations; approvers review terms and approve drafts. Recruiters and
managers do not get compensation, and only owners can confirm hires or access
employee/contract links from Recruitment. Location-restricted, assigned-only and
blocked members are not eligible for delegation. No grants are seeded.

In **Privacy and consent**, owners can revoke future outreach or remove profile
details when all processes are closed. In **Settings**, set the retention period
(30–1,095 days; default 365). Under **Access → Retention cleanup**, explicitly
confirm each batch of up to 100 expired profiles. Review legal holds before use.
This removes personal contact and resume fields, free-text closure reasons and
evaluations, not the original offer, employment, verified attendance invitation,
contract, audit record or backups. It is not full legal erasure or a scheduled job.

## Installation and boundaries

Follow the [migration guide](DATABASE_MIGRATIONS.md). After attendance people,
directory and contract pay rules, review these forward-only migrations in order:

- [Private tables, RLS and guest RPCs](../supabase/migrations/20261227010000_recruitment.sql)
- [Access, privacy and scheduling](../supabase/migrations/20261227010030_recruitment_permissions.sql)
- [Scoped workspace, confirmation and linking](../supabase/migrations/20261227010100_recruitment_workspace.sql)
- [Optional assistant projection](../supabase/migrations/20261227130000_recruitment_assistant.sql)
  requires the current native action head, protected owner proof and screen scope.
- [Candidate detail and visible submission history](../supabase/migrations/20261227151100_recruitment_candidate_detail.sql)

Keep `recruitment_private` out of exposed schemas. The owner workspace is limited
to 150 openings per site and pages of 25 submissions. Board and calendar display
the current page. Analytics aggregate visible openings across pages (one opening
on its detail screen), independently of list search and stage filters: stage counts,
time to confirmed hire, scheduled and overdue interviews and owner-only recorded
offer acceptance. Guest intake is serialized
per employer with a site-wide ceiling of 60 new submissions per minute. Before
public launch add edge abuse protection, approve retention, deletion, consent
withdrawal and backup procedures, and validate browser and PostgREST behavior on
an isolated deployment. Do not accept attachments until scanning and quarantine exist.

The sibling API's `src/lib/hr/recruitment.ts` registers `hr_jobs.list`,
`hr_applications.stage_counts` / `overdue`, `hr_candidates.pool_counts`,
`hr_interviews.upcoming` / `feedback_due` and `hr_offers.expiring` / `handoff_pending`
for direct interactive owner Ask only. These are aggregate reads, not candidate lookups.
Except for the talent pool, exact opening slug, department and branch name filters
are available. Upcoming and expiring counts support 1–90 days (default seven).
Counts below five return `null`, not zero. Both `HR_ADMIN_ASSISTANT_ENABLED` and
`RECRUITMENT_ASSISTANT_ENABLED` must be `true` on the API. Leave disabled pending
live validation; the first switch also affects the existing HR tools. No service
key, approval, ranking, outreach or automatic hiring is part of these reads.

Run `npm test -- --runInBand __tests__/recruitment` with local PostgreSQL 17;
check that the database suite did not skip. Assistant SQL tests use a fixture for
turn admission. In the API run `node node_modules/jest/bin/jest.js --config jest.harness.config.js --runInBand --runTestsByPath src/lib/hr/__tests__/recruitment-tools.test.ts`.

Not included: arbitrary pipeline templates, self-scheduling, interview panels,
structured scorecard templates, automated delivery,
e-signature, onboarding automation, automated erasure, global job discovery,
personal Home journeys and agency placements. Workspace copy is English apart
from the localized launcher and existing shared controls.