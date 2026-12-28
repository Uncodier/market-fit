# Recruitment and public Jobs

**Status:** Target design, updated 2026-12-27. See the [implementation and rollout guide](RECRUITMENT_IMPLEMENTATION.md)
for the local implementation, delegated permissions, supported tools and remaining launch gates.

An employer should be able to publish a position, receive applications without
requiring an account, schedule interviews, review evidence and hire an employee
without re-entering the same information. **Every employer can publish its own
Jobs profile in the first release.** Joining the global Jobs directory is optional
and comes later.

Implementation references: [Employees and Contracts](#employees-and-hr-contracts) ·
[Tables and components](#existing-tables-and-components) · [Instant/Assistant](#instantassistant-robots-ask) ·
[Demo mode](#demo-mode).

## 1. Product surfaces

| Audience | Proposed route | Purpose |
| --- | --- | --- |
| Hiring team | `/hr/recruitment` | Recruitment overview, shortcuts and analytics. |
| Hiring team | `/hr/jobs`, `/hr/applications`, `/hr/candidates`, `/hr/interviews`, `/hr/offers` | Dedicated HR screens with independent list controls. |
| Hiring team | `/hr/jobs/[id]` | Opening identity, details and job-scoped submissions, candidates, interviews, offers and analytics. |
| Authorized administrators | `/settings/recruitment` | Configure the employer profile, workflows, permissions and retention. |
| Public visitor | `/jobs/[siteSlug]` | Discover the employer and browse public openings. |
| Public visitor | `/jobs/[siteSlug]/[jobSlug]` | Read and share an individual publication. |
| Applicant | `/jobs/[siteSlug]/[jobSlug]/apply` | Apply as a guest or with a personal account. |
| Prospective candidate | `/jobs/[siteSlug]/talent` | Express interest without applying to an opening. |
| Applicant | `/jobs/[siteSlug]/privacy` | Withdraw optional future contact permission with the private receipt code. |
| Job seeker, later | `/jobs` | Search public openings from participating employers. |
| Account holder, later | `/home/applications`, `/home/interviews`, `/home/offers` | Manage personal submissions, appointments and offers. |

Use **Jobs** consistently for public employment pages, not a separate `/careers`
site. Keep workspace Applications (software projects) and supplier submissions
separate from job applications. Reserve `talent`, `privacy` and other fixed public route
segments when allocating unique job slugs within each employer.

## 2. Public employer profile and job pages

Follow the [Tenders directory and employer identity pattern](../app/tenders/site-identity.ts)
and the [Shop storefront](../app/shop) for navigation, branding and sharing.
Recruitment has its own publication settings. Enabling Shop or Tenders does not
publish an employer profile.

### Employer page

1. **Header:** cover, logo, company name, short introduction, industry, size range,
   general location, workplace model, website, Share and View open positions.
2. **Open positions:** searchable cards grouped by department or location. Filter by
   employment type, location and remote, hybrid or on-site work. Each card shows
   title, location, type, posting date and public salary range when applicable.
3. **About us and Culture:** mission, values, benefits, growth opportunities,
   approved photos, videos and testimonials. Use Company and Branding as draft
   defaults; publish only reviewed content, not live internal settings.
4. **Locations:** show only approved public branch details and open position counts.
5. **Join our talent pool:** optional, including when no positions are open. If
   disabled, show a clear empty state rather than a broken application form.

Settings provides Preview, Publish, Unpublish, Copy link and Download QR code.
Preview requires permission and must never appear in a directory or search index.

### Publication and visibility

Keep the internal opening, its published revision and application intake separate.
An internal salary budget, private interview notes or an unpublished edit must
never change the public page. Publish a reviewed revision with a stable URL.

| Visibility | Who can read it? | Discovery |
| --- | --- | --- |
| Private | Authorized hiring team | Workspace only |
| Internal | Verified eligible employees | Internal listing only |
| Unlisted | Holders of an expiring, revocable invitation | No directory or indexing |
| Public | Anyone while published | Employer page; global listing and indexing by explicit choice |

The job page shows responsibilities, requirements, benefits, location, employment
type, deadline, approved compensation disclosures, candidate-facing hiring steps,
Apply, Share and other open roles. Do not expose internal approval rules. Support
social previews, a sitemap and `JobPosting` metadata only for eligible public jobs
accepting applications. Remove stale discovery entries when eligibility ends.

Allow a published page to say **Applications closed** while review continues.
Recheck portal status, active site, visibility, publication window, opening status
and intake at submission time, not just when rendering the form. Unpublishing a
portal removes public access without deleting applications already received.

### Guest application

Ask for name, email, optional phone, resume, optional portfolio, job-specific
questions and acknowledgement of the current privacy notice. Keep permission for
future opportunities separate, optional and unchecked. Avoid collecting sensitive
identity documents before they are necessary.

On submission, save the publication and form revisions, answers, submitted resume
version, source and receipt time. Start the application in the initial stage,
notify the recruiter and confirm receipt to the applicant. Retrying the same
submission must not create two applications or send duplicate confirmations.
Never disclose whether a matching candidate already exists.

A spontaneous submission records areas of interest, preferred locations and
permission for future contact. It creates no opening, application or employee.

## 3. Recruiter workspace

Keep **View public page**, **Settings** and **New** in the header. New offers
permission-aware actions for jobs, candidates, applications, interviews and offers.

| Screen or detail tab | Primary view | Daily work |
| --- | --- | --- |
| Overview | Today and Needs attention | Review new applications, upcoming interviews, overdue feedback, aging stages and expiring offers. |
| Jobs | Table, board or calendar | Manage openings, headcount, owners, deadlines and publications. |
| Applications | Stage board, table or calendar | Filter by opening, recruiter, location and source; open details without losing position. |
| Candidates | Private directory and talent pools | Review professional history, documents, past applications and next actions. |
| Interviews | Day, week, month or list | Filter by interviewer, opening and location; schedule, reschedule and record attendance. |
| Offers | Status table | Prepare, approve, revise and record responses to offers. |
| Analytics | Funnel and time reports | Identify delays, workload and sourcing outcomes. |

### Jobs and headcount

Capture title, department, branch, work model, employment type, number of positions,
manager, recruiter, private budget and currency, description, requirements, skills,
benefits, pipeline, application form, opening date, deadline and target hire date.
The job detail contains Overview, Applications, Interviews, Evaluations, Publication
and Activity.

An opening moves from Draft through optional Pending approval to Open. It can be
Paused, reopened, Filled or Closed. One opening can represent five positions.
Derive filled positions from confirmed hires, not accepted offers. At capacity,
stop intake and prompt the recruiter to resolve remaining applications individually.

### Applications and pipelines

**One card represents one application, not one person.** A designer applying to two
openings has one employer-scoped candidate profile, two independent histories and
potentially different resumes. Closing one does not close the other.

| Template | Suggested stages |
| --- | --- |
| Quick | Applied → Interview → Offer → Hired |
| Standard | Applied → Screening → Contacted → Interview → Assessment → Final interview → Offer → Hired |
| Technical | Applied → Screening → Technical test → Technical interview → Team interview → Offer → Hired |
| Executive | Sourced → Initial contact → Interviews → References → Approval → Negotiation → Hired |

Configure stage label, order, color, reporting category, owner, target duration,
required tasks, scorecard and communication template. Pin a pipeline revision to
each process. Editing a template must not rewrite live applications or history.

Cards show candidate, job, source, recruiter, time in stage, next action, next
interview and pending reviews. Reuse [collection grouping](COLLECTION_GROUPING.md).
Grouping by recruiter is not a stage change. Validate transitions on the server,
record previous and next stages, actor, reason and time, and restore the original
card on a rejected move. Dragging cannot send an offer or confirm employment.

Store Rejected, Withdrawn, Offer declined and Position cancelled as closure
outcomes with the last active stage, reason, actor and timestamp. Keep appointment
status, hiring outcome and offer status independent.

### Candidates and talent pools

The candidate page includes contact preferences and time zone, professional
experience, skills, education, links, availability, source, owner and next action.
Tabs: Overview, Applications, Activity, Interviews, Documents and Evaluations.
Show only authorized data, including when multiple applications share a profile.

Offer manual and rule-based pools for referrals, previous finalists, internships,
locations and seasonal hiring. Check current contact permission before outreach.
Flag possible duplicates for authorized review; an email, phone or display name
alone never proves identity or authorizes merging two profiles.

## 4. Appointments, evaluations and hiring

### Interview scheduling

Start with manual scheduling. Later add private self-scheduling links, round-robin
assignment and panel availability. Support phone, video, on-site, technical,
group and final interviews. Capture application, type, participants, start, end,
time zone, location or meeting link, scorecard and reminder preferences.

Reuse [calendar availability](../app/book/availability.ts), [calendar invitations](../lib/calendar/invite.ts)
and [Reservations views](../app/reservations/components). Do **not** call the
existing [commercial booking writer](../app/book/actions.ts) unchanged: it finds
or creates a Lead and writes a commercial meeting task. Interviews need a private
writer and shared busy intervals without applicant details in general calendars.

- States: Pending scheduling, Scheduled, Confirmed, Completed, Cancelled and No-show.
- Check all required interviewers and buffers at confirmation. Concurrent requests
  for the same unavailable slot must leave only one successful reservation.
- Preserve rescheduling history, release the old slot only on success and replace
  obsolete reminders. Show local times to each participant, including DST changes.
- Send confirmations and optional reminders 24 hours and one hour before the event.
  For on-site interviews, share only check-in details with Visits.

### Structured evaluation

Define job-related competencies, consistent questions and anchored ratings from
1 to 5 plus Not evaluated. Require evidence for ratings; missing evidence is not
a zero. Record strengths, open questions and a recommendation: Strong yes, Yes,
No, Strong no or Insufficient evidence. Preserve the scorecard revision and author.
Reviewers submit independently before seeing peer feedback where permitted.
No score, assistant or workflow may automatically rank, reject or hire candidates.

### Offers and employee handoff

An offer contains role, amount, currency, pay frequency, benefits, bonuses,
schedule, proposed start, expiry, approver and document revision. Use Draft,
Pending approval, Approved, Sent, Negotiating, Accepted, Declined, Expired and
Withdrawn. A changed offer requires a new revision and renewed approval. A response
must reference the current sent version. Acceptance is not a signed contract.

### Employees and HR Contracts

**Accepted offer → Confirm hire → Open employee → Review employment terms.**
The first two actions belong to Recruitment. The last two use the existing
[employee profile](../app/employee/employee-workspace.tsx) and [HR → Contracts](ATTENDANCE_IMPLEMENTATION.md#hr-contracts),
not the proposed [Sales contracts](CONTRACTS_DESIGN.md). An application never
creates a worker, a payroll assignment or a signed document by itself.

1. **Match the employee.** From the accepted offer, an authorized HR administrator
   reviews the candidate, role, branch, department, manager and effective date.
   Search the same site's [organization directory](../app/hr/people-actions.ts)
   including terminated staff. Show employee number and branch to disambiguate.
   Do not infer a match from an email, name, login or pending attendance request.
2. **Choose one path.** For an internal move, explicitly link the active employee;
   show proposed changes side by side and preserve the employee number, reporting
   history and current terms. For a new hire, reuse the `provisionEmployee`
   validation and call `attendance_provision_employee` with `p_enable_attendance=false`
   inside the hire transaction, not as a separate advance write.
   This [RPC](../supabase/migrations/20261205020000_attendance_people.sql) makes employment
   active immediately. Keep a future start pending until effective confirmation;
   do not provision early. Block ambiguous matches and rehires of terminated staff
   for HR review rather than reactivating or creating a duplicate.
3. **Confirm once.** A new transactional RPC must lock the opening, recheck
   capacity, actor, site, branch, application and current accepted revision, and
   commit any provisioning, employee link, hire and stage change together. Enforce one hire per
   `(site_id, application_id)` and return that result on replay. An internal move
   fills one position without growing the roster. A failed transaction leaves the
   offer accepted, not Hired. Separate browser calls to existing RPCs are not atomic.
4. **Review terms separately.** Show **Open employee** (`/employee/[id]`) and,
   only with [Contracts and Payroll access](../app/hr/contracts/access.ts),
   **Review contract**. The unrestricted owner can link matching existing terms,
   create an assignment or publish a revision. Adapt [ContractForm](../app/hr/contracts/form.tsx)
   to lock the confirmed employee and preview values from the accepted revision;
   prefill only the confirmed start, rate and rate unit. Never send compensation in URLs.
5. **Reconcile the result.** Validate employee and site again before linking the
   saved ID to the hire. Open `/hr/contracts/[id]` for that exact assignment.
   If blocked or interrupted, keep the hire and show the owner **Contract pending**;
   reconcile before retrying. Never repeat the hire or overwrite later terms.

Use [contract validation](../lib/payroll/contracts.ts): compare offer currency with
the payroll calendar, distinguish rate unit from pay frequency, and confirm dates,
rate, pay lag, overtime, withholding, contributions and reason. Do not infer a
weekly rate from an annual offer or turn bonuses into earnings. Hourly terms
require attendance tracking, not automatic enrollment. Preserve the [existing guards](../supabase/migrations/20261221040000_contract_pay_rules.sql)
for overlaps, closed periods and dated earnings. A revision gets a new ID; retain
the original hire link and show the effective terms in the [employee payroll view](../app/employee/payroll-contract.tsx).

Offer acceptance, confirmed hire, effective terms and signature evidence are
independent. Attach an approved signed PDF only through the [private dossier](HR_PRIVATE_DOSSIER.md)
with `write_documents`; reading requires `read_documents`. Do not copy resumes or
feedback, invite a Team member, enroll attendance or run payroll. A proposed
**Source application** link on employee and contract details requires independent
Recruitment access; otherwise omit the link and all candidate metadata.

## 5. Collections and reuse boundaries

Extend the [proposed Records templates](UX_PERSONALIZATION_RECORD_EXTENSIONS.md)
for openings and applications conceptually. They are not an installed ATS. The
following are proposed logical collections, not a migration specification.

| Collection group | Proposed names | Ownership rule |
| --- | --- | --- |
| Employer and publication | `recruitment_portals`, `job_openings`, `job_publications` | A site owns openings; only approved publication revisions are public. |
| Intake | `job_application_forms`, `candidate_applications`, `job_application_responses` | Each application links one candidate and one opening in the same site. |
| Private profiles | `recruitment_candidates`, `candidate_documents`, `candidate_consents` | Employer-scoped identity, versioned files and purpose-specific permissions. |
| Process | `recruitment_pipelines`, `recruitment_stages`, `application_stage_history` | Versioned definitions and chronological movements. |
| Interviews | `recruitment_interviews`, `interview_participants` | Many appointments per application, multiple participants per appointment. |
| Feedback | `recruitment_scorecards`, `candidate_evaluations` | Versioned criteria and independent reviewer submissions. |
| Offers and hiring | `employment_offers`, `employment_offer_versions`, `recruitment_hires` | Pin `application_id`, `accepted_offer_version_id`, `employee_id`, effective date and confirming actor. Keep the optional original `contract_id` owner-only. |
| Talent pools | `talent_pool_submissions`, `recruitment_talent_pools`, `recruitment_talent_pool_members` | Interest or pool membership does not imply an application. |
| Governance | `recruitment_access`, `recruitment_activity` | Scoped grants and metadata-only audit history. |
| Personal account, later | `professional_profiles`, `professional_experiences`, `professional_education`, `professional_resumes`, `saved_jobs`, `job_alerts` | Person-owned, private by default; share selected revisions only. |

### Existing tables and components

Use site-scoped references, not copies. Resolve the site from verified access;
validate every relation within that site. Keep private schemas behind their RPCs.

| Existing data | Recruitment use | Write boundary |
| --- | --- | --- |
| `sites`, `locations` | Employer and active branch IDs for openings, interviews and hires. | Publish only the approved snapshot, never live internal settings. |
| `attendance_employees` | `recruitment_hires.employee_id` references the stable employee ID, not `user_id`. Department and job title are directory fields. | Use the [People operations](ATTENDANCE_PEOPLE_API.md) for provisioning and `attendance_update_directory` for confirmed changes. |
| `attendance_employee_locations`, `attendance_private.reporting_lines` | Branch assignments and effective manager history. | Use `attendance_assign_location` for secondary branches and `attendance_set_manager` for reporting changes. Do not silently replace the primary branch. |
| `attendance_private.pay_contracts`, `attendance_private.pay_terms` (effective view) | Original assignment ID and effective terms for that employee. No second contracts table. | [Contracts actions](../app/hr/contracts/actions.ts): `hr_contracts` for reads, `payroll_assign` for creation and `hr_revise_contract` for replacement. Never expose private rows to recruiters. |

| Proposed screen | Reuse from the app | Adaptation |
| --- | --- | --- |
| Seven tabs and list controls | [HR tabs](../app/hr/page.tsx) and [Contracts list](../app/hr/contracts/page.tsx): `ResponsiveTabsList`, `StickyHeader`, `TopBarPrimaryActions`, `SearchInput`, `MobileFiltersDrawer`, `Pagination`. | Keep filters on return, localize labels, distinguish loading, denied, empty, no results and retry. Use a separate Recruitment permission. |
| Jobs, Applications, Candidates, Offers | [Table](../app/components/ui/table.tsx) and [document list](../app/components/documents/document-list.tsx): `DocumentListHead`, `DocumentListRow`, `EntityCell`, `StatusDot` as in [ContractsTable](../app/hr/contracts/table.tsx). | Supply authorized columns and row IDs, not contract rows. Filter before paging; keep the server total and displayed detail order. |
| Applications board | [GroupableBoard and CollectionGroupingBoard](../app/components/ui/collection-grouping-board.tsx), [GroupingSelector](../app/components/ui/grouping-selector.tsx). | Native stage moves use application IDs and transition checks. Group only loaded rows; omit `move` for derived groups, read-only access and demos. |
| Employee and manager selection | [RelationSelect](../app/components/ui/relation-select.tsx) with bounded [People searches](../app/hr/people-actions.ts). | Select existing authorized IDs only. New employment requires the separate confirmation above. |
| Interviews | [ReservationCalendar](../app/reservations/components/ReservationCalendar.tsx) layout and [time zone field](../app/reservations/components/reservation-timezone-field.tsx). | Extract shared presentation where coupled to reservations. Use private interview data and handlers, never customer, payment or booking actions. |

### Shared modules

| Existing surface | Reuse | Boundary |
| --- | --- | --- |
| Records | Job descriptions, question banks, interview guides, competency frameworks, test templates, policies, benefits and onboarding checklists. | Use [field and relation patterns](RECORD_SCHEMA_REPAIR.md), not generic shared records for resumes or feedback. |
| Deals, Leads, Segments, Finder | Boards, detail layouts, filters and list patterns. | No automatic prospect creation, enrichment or commercial outreach. |
| Tasks, Control Center, Notifications | Follow-up assignments, due dates and onboarding. | Generic reminders link to authorized details without exposing personal data. |
| Chat, Copywriting, Channels | Interview and status message templates. | Require private routing, valid contact permissions and separate access from sales. |
| Content, Canvas, Campaigns, Assets | Public employer branding, job promotion and source attribution. | Use approved media only; never place applicant files in public assets. |
| Requirements, Procurement, Quotations | Hiring requests, approval patterns and revision-aware documents. | No purchase, quotation, payment or accounting side effects. |
| Team, Locations, Employees, Contracts | Interviewers, branches, manager assignment and employment terms. | Assignment alone does not grant access to all candidate or compensation data. |
| Reports, Agents, Workflows | Scoped aggregates, administrative assistance and reminders. | Never broaden access or make automated employment decisions. |

## 6. Settings, permissions and privacy

Provide ready-to-use defaults for pipelines, interview types, calendars, forms,
scorecards, offers, messages, sources and closure reasons. Group these alongside
Jobs page, Automations, Permissions and Privacy & retention in Recruitment settings.

| Capability | Scope |
| --- | --- |
| Recruitment administrator | Configure authorized processes and portal settings. |
| Recruiter | Manage assigned openings, candidates and follow-ups. |
| Hiring manager | Review applications and decisions for assigned openings. |
| Interviewer | View required details and submit assigned evaluations only. |
| Offer approver | Review authorized compensation and offer revisions. |
| HR manager | Confirm employment and authorized document transfer. |
| Applicant | Access only their own submissions and explicitly shared information. |

These are capabilities, not new global workspace roles. Follow the [security guide](SECURITY.md):
enforce site, branch, assignment and action permissions on the server and through
database policies. Public responses use allowlisted fields. Never expose notes,
evaluations, hidden budgets, candidate lists or internal contacts through public
pages, search, exports, notifications, assistants or shared calendar entries.

Before guest intake, define abuse limits, private upload quarantine, file type and
size validation, malware scanning, authorized download and abandoned file cleanup.
Audit access without storing sensitive payloads in logs. Define retention periods,
withdrawal, erasure and backup expiry by purpose and jurisdiction before launch.
Revoking future-contact permission must stop outreach without rewriting an active
application. Review local disclosures and consent requirements before publication.

## 7. Automation and reporting

| Trigger | Suggested action |
| --- | --- |
| Application received or unreviewed for 48 hours | Send receipt once; remind the assigned recruiter if still pending. |
| Authorized interview stage entered | Offer a private booking link; cancel obsolete invitations when the process closes. |
| Interview completed | Request feedback and remind the interviewer after 24 hours if incomplete. |
| Human decision recorded | Prepare a closure message or request approval for the next step. |
| Offer awaiting approval or nearing expiry | Notify the authorized owner. |
| Hire confirmed | Start approved onboarding tasks and check remaining positions. |

Make deadlines configurable and suppress duplicate sends. An authorized assistant
can draft descriptions and interview guides, summarize selected resume evidence
with source references and identify overdue work. It cannot bypass visibility,
send unapproved decisions or infer protected characteristics.

Measure time to fill per position (opening to confirmed hire), time to hire
(application entry to acceptance), first response, time in stage, stage conversion,
source of hire, workload, no-shows and offer acceptance. Count one application
per funnel cohort and one resolved offer per negotiation, not every revision.
Track public page visits, started forms and successful submissions separately.
Report cost per hire only with attributable costs. Restrict sensitive breakdowns.

### Instant/Assistant (Robots Ask)

Use the existing [interactive assistant](../app/api/robots/instance/assistant/route.ts),
not a second recruiting bot. [Ordinary Help](SCREEN_HELP.md) passes a screen label,
not the selected candidate, filters or permissions. Keep private records in the
workspace. A suggestion drafts a question; it never executes a tool.

**Existing API contracts.** In the separate API checkout, see `src/lib/hr/people.ts`,
`src/lib/hr/tools.ts`, `src/app/api/robots/instance/assistant/assistant-tools.ts`
and `supabase/migrations/20261207020000_hr_mcp_bridge.sql`. These definitions
do not prove live enablement. They require `HR_ADMIN_ASSISTANT_ENABLED`, a fresh
interactive user session and a verified action bound to site, actor and instance.

| Tool | Existing actions | Boundary for Jobs |
| --- | --- | --- |
| `hr_employees` | `list`, `roster_preflight`, `roster_import` | Page counts and roster outcomes for authorized admins. Neither identity matching nor confirmation of a hire. Never import applicants as a roster. |
| `hr_contracts` | `list`, `assign_template` | Owner-only page counts or assignment of reviewed terms with known template, employee, dates, rate and reason. No individual records, offer conversion or automatic hire link. |

**Target Recruitment tools** (partial local registration, gated). Start with bounded reads. Use the
same interactive HR restrictions plus the Recruitment capability, opening and
branch checks for every call. A recruiter without HR admin access uses the UI.

| Proposed tool | Action and inputs | Result or next step |
| --- | --- | --- |
| `hr_jobs` | `list` by status and page; `draft_description` from reviewed public role requirements | Count visible openings or return draft copy for human review. Never publish. |
| `hr_applications` | `stage_counts` by opening; `overdue` by stage and age | Authorized counts and Applications destination, never a ranked shortlist. |
| `hr_candidates` | `pool_counts` by pool and current contact permission | Aggregate eligible profiles and Candidates destination. No contact details, exports or outreach. |
| `hr_interviews` | `upcoming` or `feedback_due` for a bounded date range and time zone | Counts and Interviews destination. No participant names, notes or meeting links. |
| `hr_offers` | `expiring` by date; `handoff_pending` for authorized HR staff | Counts and Offers destination. No amounts, acceptance, assignment or hiring action. |

For example, **“How many interviews still need feedback this week?”** uses
`hr_interviews.feedback_due`. **“Hire this candidate”** opens the private review
flow, not `roster_import` or `assign_template`. Resume summaries require a
separately authorized private viewer with source references, not ordinary Ask.

- Register handlers, schemas, router `tool-screen-map.json` entries and SQL checks
  together in the API. Keep HR tools out of Gear, workflow/MCP catalogs, API-key
  runs and public Jobs. Do not expose them through ordinary Help discovery.
- For existing HR writes, preview `action` + `items`, display `confirmation_message`
  verbatim and wait for the user's exact confirmation. Apply with only `action`
  and `apply: true`. On an uncertain result, reconcile in HR; never retry blindly.
- Return only permitted aggregates and safe screen destinations for private reads.
  Suppress identifying small groups. No raw rows, IDs, files, pay or feedback in
  model results, shared history or telemetry. Deny stale access without fallback.

### Demo mode

Local entry: `/demo?client=demo-ecom-es-456&lang=es&page=/hr/recruitment`.
Extend the [workforce walkthrough](WORKFORCE_DEMO.md) for `demo-saas-en-123` (USD),
`demo-ecom-es-456` (EUR) and `demo-habituall` (MXN). Use [getWorkforceDemo](../lib/demo-data/workforce.ts)
for branch, employee, manager, currency and relative dates, and [demoContracts](../app/hr/contracts/demo.ts)
for matching assignments. Do not seed a database or change the sample payroll weeks.

1. Preview two public jobs and one internal opening. The employer preview hides
   the internal role. Show the guest form with fictional data and no submission.
2. Find one candidate in two pipelines, switch board/table, inspect an upcoming
   interview and overdue feedback, then compare an accepted offer awaiting HR
   confirmation with a completed hire. Only the latter fills a position.
3. Follow the completed hire to an existing active demo employee and that same
   employee's active contract. Show an internal move without adding a worker.
   Preview a suggested Ask without sending a turn.

Follow [HR workspace selection](../app/hr/workspace.tsx): require the demo ID to
match the selected site, isolate caches and clear selection on site changes.
Disable live queries and writes, including drag saves, uploads, publication,
invitations, assistant calls and payroll actions. Reject direct live requests
with a [demo cookie](../app/hr/live-request.ts). A missing fixture must not fall
back to real data. The preview is not a public listing or an applicant session.

## 8. Delivery plan

1. **Recruitment Core and public Jobs:** employer profile, job detail, guest and
   spontaneous intake, protected resumes, candidates, application board and table,
   pipeline templates, manual appointments, evaluations, offer tracking, confirmed
   hiring, existing employee and contract links, shared UI, read-only demo,
   overview, privacy controls and audit history.
2. **Productivity:** self-scheduling, panels, round robin, reminders, private
   communications, advanced forms, dynamic pools, offer delivery and onboarding.
3. **Jobs network:** opt-in global directory, company discovery, moderation and
   reporting, saved jobs, alerts, professional profiles and personal Home views.
   Apply with Makinari shares explicitly selected profile, resume and credential
   revisions. Later profile edits never rewrite a submitted application. Verify
   ownership before linking a guest submission to an account.
4. **Expansion:** gated Instant/Assistant tools, sourcing integrations, recruitment
   campaigns, referrals, high-volume hiring, workforce planning and agency support.
   For agencies, link the client to commercial work and record a placement instead
   of creating an employee of the agency. Never treat the candidate as the buyer.

## 9. Release acceptance scenarios

These are proposed checks, not executed tests. Use isolated fixtures and verify
denials as well as successful flows.

- Publish an employer with two public jobs and one private job. Verify the profile,
  direct links and metadata reveal only approved content, even without a login.
- Disable intake while a guest form is open. Reject the stale submission. Retry
  a valid submission and verify one receipt, application and initial history entry.
- Accept spontaneous interest with no job open. Verify no fake application,
  Lead, employee, workspace invitation or marketing enrollment is created.
- Apply to two openings with different resumes. Close one process, edit the
  pipeline template and verify both original histories and documents remain intact.
- Schedule an interview across time zones, test simultaneous bookings and then
  reschedule. Verify busy time, reminders and interview history remain consistent.
- Verify an interviewer cannot read other applications, restricted salaries or
  another employer's documents. Revoke access and repeat the reads and downloads.
- Reject an outdated offer response. Confirm the final available position twice
  and verify only one hire, one headcount increment and no automatic attendance,
  payroll or account activation.
- Unpublish the profile and verify public discovery stops while authorized staff
  retain access to existing applications under the retention policy.
- Confirm an internal move and a new hire. Verify employee IDs, roster growth
  only for the latter, and no early activation for a future start. Reject an
  ambiguous, terminated or cross-site match without a partial write.
- Retry a blocked contract revision after resolving a date conflict. Verify the
  previous assignment remains intact on failure, the new ID belongs to the same
  employee and a recruiter without owner access cannot see the terms.
- Compare board and table IDs after filtering and paging. Reject a stage change
  and verify the original card, focus and position are restored.
- Verify permitted Ask counts against the scoped UI. Deny revoked access, stale
  confirmations and background calls. Inspect transcripts for private fields.
- Run the demo walkthrough in all three sites and switch sites mid-session.
  Verify matching employee/contract links, unchanged payroll and no live Jobs,
  HR or assistant traffic, including when a fixture is missing.
