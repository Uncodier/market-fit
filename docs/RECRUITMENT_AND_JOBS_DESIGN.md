# Recruitment and public Jobs

**Status:** Proposed product design, 2026-12-21. Routes, collections, permissions and
integrations below are requirements, not evidence of implementation or deployment.

An employer should be able to publish a position, receive applications without
requiring an account, schedule interviews, review evidence and hire an employee
without re-entering the same information. **Every employer can publish its own
Jobs profile in the first release.** Joining the global Jobs directory is optional
and comes later.

## 1. Product surfaces

| Audience | Proposed route | Purpose |
| --- | --- | --- |
| Hiring team | `/hr/recruitment` | One HR navigation entry with seven workspace tabs. |
| Authorized administrators | `/settings/recruitment` | Configure the employer profile, workflows, permissions and retention. |
| Public visitor | `/jobs/[siteSlug]` | Discover the employer and browse public openings. |
| Public visitor | `/jobs/[siteSlug]/[jobSlug]` | Read and share an individual publication. |
| Applicant | `/jobs/[siteSlug]/[jobSlug]/apply` | Apply as a guest or with a personal account. |
| Prospective candidate | `/jobs/[siteSlug]/talent` | Express interest without applying to an opening. |
| Job seeker, later | `/jobs` | Search public openings from participating employers. |
| Account holder, later | `/home/applications`, `/home/interviews`, `/home/offers` | Manage personal submissions, appointments and offers. |

Use **Jobs** consistently for public employment pages, not a separate `/careers`
site. Keep workspace Applications (software projects) and supplier submissions
separate from job applications. Reserve `talent` and other fixed public route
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

| Tab | Primary view | Daily work |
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

After acceptance, **Hire candidate** asks authorized HR staff to confirm the
employee match, branch, department, manager and start date. Recheck remaining
capacity and permissions. Record one hire per application and link the existing
or new employee without duplicating headcount on retries. A failed handoff must
be visible and recoverable, not reported as Hired.

Use the [employee provisioning contract](ATTENDANCE_PEOPLE_API.md) with attendance
explicitly disabled for HR-only creation. Prepare the employment contract and
onboarding checklist separately. Do not automatically invite a workspace user,
activate attendance, run payroll or transfer interview notes. Transfer only
necessary approved documents under [private dossier permissions](HR_PRIVATE_DOSSIER.md).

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
| Offers and hiring | `employment_offers`, `employment_offer_versions`, `recruitment_hires` | Record the accepted revision and confirmed employee link separately. |
| Talent pools | `talent_pool_submissions`, `recruitment_talent_pools`, `recruitment_talent_pool_members` | Interest or pool membership does not imply an application. |
| Governance | `recruitment_access`, `recruitment_activity` | Scoped grants and metadata-only audit history. |
| Personal account, later | `professional_profiles`, `professional_experiences`, `professional_education`, `professional_resumes`, `saved_jobs`, `job_alerts` | Person-owned, private by default; share selected revisions only. |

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

## 8. Delivery plan

1. **Recruitment Core and public Jobs:** employer profile, job detail, guest and
   spontaneous intake, protected resumes, candidates, application board and table,
   pipeline templates, manual appointments, evaluations, offer tracking, confirmed
   hiring, overview, privacy controls and audit history.
2. **Productivity:** self-scheduling, panels, round robin, reminders, private
   communications, advanced forms, dynamic pools, offer delivery and onboarding.
3. **Jobs network:** opt-in global directory, company discovery, moderation and
   reporting, saved jobs, alerts, professional profiles and personal Home views.
   Apply with Makinari shares explicitly selected profile, resume and credential
   revisions. Later profile edits never rewrite a submitted application. Verify
   ownership before linking a guest submission to an account.
4. **Expansion:** administrative assistant, sourcing integrations, recruitment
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
