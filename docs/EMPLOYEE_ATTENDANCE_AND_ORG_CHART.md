# Employee attendance, organization chart, payslips and payroll accounting

**Status:** Product requirements with a local implementation in progress. See [implementation and rollout status](ATTENDANCE_IMPLEMENTATION.md) for verified workflows, external dependencies and remaining gaps. Neither this document nor the local migrations activate live pricing, fiscal issuance or provider integrations.

An employer should be able to import its entire workforce into an organization chart, enable attendance for a subset, and export approved time to payroll. An employee should be able to scan a branch QR code and register or clock in on their phone without buying a workspace seat. Attendance and Organization Chart are separate apps backed by one employee collection per site.

## 1. Identity, enrollment and access

Keep personal identity, employment status, attendance enrollment and workspace membership separate. Creating an account identifies a person; it does not prove employment. An attendance-only employee gets a personal clock and access to their own receipts and correction requests, not a workspace app. Existing workspace permissions do not change when someone enrolls.

| Enrollment path | Required behavior |
| --- | --- |
| A. Employer-provisioned | HR creates a profile or imports a CSV. The employee proves control of the prearranged identity to claim the existing profile. Never create a second profile or charge to complete a claim. |
| B. Corporate-domain self-registration | An authorized administrator opts in, proves ownership of a non-public corporate domain, defines eligible attendance assignments and authorizes paid capacity. The applicant verifies their own mailbox. Autoactivate only when all conditions hold; otherwise queue for review. Do not infer an employer from an ambiguous or shared domain. |
| C. Pending self-registration (default) | An applicant without corporate email can register on web or WhatsApp. Record the requested branch and channel. Only an authorized administrator can approve, assign a branch, reject or request verification. |

Enrollment states are pending, active, rejected and deactivated per site. Pending applicants get **no default role, permissions, workspace membership, apps, directory entry, seat reservation or charge**. A private receipt lets them finish verification or check only their own request. Do not merge identities by display name or a phone number typed in chat. Send ambiguous matches to HR. A new scan cannot reverse an administrative rejection or termination. Record the actor or automatic rule, time and reason for each decision and notify the applicant privately.

## 2. Branch QR and employee journey

| Branch QR mode | Employee journey | Required evidence at punch time |
| --- | --- | --- |
| Live QR on a display | Scan the rotating code and sign in with the phone number linked to the employee profile. Offer a one-time login code via SMS, WhatsApp or Telegram. Enable each delivery option only after verifying that it reaches the account bound to that number; a chat handle is not proof. | Valid live QR and a fresh biometric confirmation on the employee's registered device. Verify a challenge bound to the punch; do not collect fingerprints or face images. Also require location if branch policy calls for it. |
| Static QR on a sign | For a branch without a display, or an explicitly authorized fallback, scan the printed code and sign in to the personal attendance account (or use its active session). | Valid session and fresh device location within the assigned branch radius and accuracy limits. A photo of the sign or a saved link is not proof of presence. If location is unavailable or unacceptable, offer review instead of confirming the punch. |

1. Bind both codes to the site and branch and allow an administrator to revoke them. The live code is also bound to a display and expiry; start the pilot at 30 seconds and measure scanning time. The printed code contains only a revocable branch reference, not a login credential. Enforce permitted modes on the server; a failed biometric check does not automatically enable static mode.
2. The scan opens a mobile page naming the branch. The web path supports sign-in, recovery and account creation. The WhatsApp handoff uses a short-lived opaque reference with no personal information. Gear guides identity creation or linking over the verified business channel, using a secure web continuation for mailbox verification where required.
3. Require active enrollment for the branch before offering a punch. If sign-in does not match a preloaded profile, offer verification of the prearranged identity or HR review rather than creating another employee. If a live QR expires during sign-in or approval, require a fresh scan; a static QR instead requires a fresh location at punch time. Approval never backdates a clock-in; the employee may request a correction for the wait.
4. Show the intended action and branch explicitly. When policy requires presence, ask for a current device location at punch time only. Evaluate distance and reported accuracy on the server. A QR identifies the branch, not the employee or their physical location. Rotation limits stale screenshots; it does not prove presence. A typed coordinate or manually placed chat pin is not equivalent to a current reading.
5. Confirm the action and return the server-recorded time in the branch time zone, action, branch, result and receipt. Distinguish **confirmed**, **pending review** and **not recorded**. Repeated taps, network retries and duplicate channel deliveries return the same receipt for the same operation. Colleagues can use the same live QR independently. Never toggle entry into exit on retry.

## 3. Attendance policies and records

Configure entry and exit independently. Define site defaults and explicit branch or group overrides. Resolve conflicts deterministically, show the effective rule before confirmation, and retain its version on the punch.

| Example | Entry | Exit |
| --- | --- | --- |
| On-site with display and location policy | Live QR flow plus acceptable location at an assigned branch | Repeat the live QR flow and location check at the same branch |
| On-site with printed sign | Static QR flow at an assigned branch | Same sign and session may be reused; check current location again |
| Rotating staff | On-site at an assigned branch | On-site at another assigned branch; retain both branches |
| Field staff | On-site at base | Explicit remote checkout; no return trip required |
| Exception | Offer review when GPS is denied, accuracy is inadequate or the display fails | Employee proposes a missing time and reason; an authorized reviewer decides |

Support branch radius, maximum location uncertainty, local time zone, breaks, multiple work intervals, overnight shifts, open shifts and exception handling. Do not close a shift at midnight. A connectivity or GPS failure is neither confirmed attendance nor an automatic absence or pay deduction.

Store original punches separately from editable HR fields: employee, site/branch, action, server timestamp, channel, applicable policy, presence result and receipt. Derive timesheets from punches and approved adjustments. A correction records original value, proposed value, reason, requester, reviewer, decision and time. Employees cannot approve their own adjustments. Minimize raw location storage; show the reason for collecting it, the alternative and the retention policy before requesting it. Do not track staff between punches.

## 4. Organization Chart app and custom HR collection

Use one stable employee ID per person and site across HR, Attendance and future payroll. The profile is one user-facing dossier, not one record readable by anyone who can see an org chart.

| Section | Contents | Visibility |
| --- | --- | --- |
| Directory | Employee number, display name, role, department, direct manager, primary and assigned branches | Explicit directory permission within authorized scope |
| Employment | Hire and termination dates, contract type, contracted hours, employment status, cost center and assignment history | Authorized HR staff |
| Private details and documents | Private contact details, emergency contact, locally required identifiers, contracts and attachments with type and validity | Separate personal-data and document permissions; no permanent public file links |
| Compensation | Rate or salary, currency, frequency and effective dates | Compensation/payroll permission; not inherited by a manager |
| Attendance | Enrollment, policies, timesheets, incidents and links to original punches | Same scope as Attendance; no duplicate editable punches |

HR can define typed custom fields with a purpose and access classification. New fields are private by default. Do not publish sensitive fields through generic Records, search, exports, assistants or attachments until equivalent access, retention and audit controls are verified. See [Record schema limitations](RECORD_SCHEMA_REPAIR.md).

Provide an expandable chart and searchable, server-paginated directory with department, role, branch, cost center and employment-status filters. Opening a person from either view or from Attendance resolves to the same permission-filtered profile. Do not load the whole workforce for a search. Support multiple roots and explicitly unassigned employees.

An employee has at most one current direct manager within the same site. Reject self-reporting, cycles and cross-site relationships, including concurrent edits and imports. A reporting line **does not grant approval or data access**. Use the [agent hierarchy](AGENT_REPORTING_HIERARCHY.md) as a visual reference only; employees are not agents. Record effective dates, prior values and change actors. A July transfer must not rewrite June attendance or compensation. On termination, revoke employee attendance access on both channels, remove the person from the active chart, preserve authorized history and flag direct reports for reassignment without guessing a successor.

## 5. Apps, Settings and Navigation

| Surface | Requirements |
| --- | --- |
| Attendance | Today by branch, open shifts, employee history, incidents, correction decisions, timesheet approval and period export. Filter and paginate on the server. |
| Organization Chart | Chart and Directory tabs, both opening the shared employee profile. Pending applicants appear only in the restricted approval queue. |
| Settings → Attendance | Enrollment modes, verified domains, paid capacity, the approval queue, permitted QR modes per branch, display and printed-code issuance/revocation, login delivery channels and location retention. |
| Settings → Human Resources | Departments, positions, custom fields, visibility, HR administrators, CSV import, audit and retention. The Payroll tab owns contract templates, pay calendars and calculation rules (section 8). Share the approval queue; do not approve twice. |
| Navigation | Permission-scoped shortcuts: Attendance Today, Incidents, Pending Applications, Show Branch QR, Organization Chart, Employee Directory and each Settings section. Enforce the same access on direct API calls. |
| Personal access | Mobile link or WhatsApp for one's own attendance only; no workspace navigation. |

Import must preview duplicates, ambiguous claims, pending records and paid impact before confirmation. Supervisors may review only assigned branches with explicit review permission. Approving enrollment, reviewing hours, viewing compensation, configuring rules and authorizing spend are distinct capabilities.

## 6. Proposed employee self-service tools for the instance assistant

The instance assistant (application entry point: `/api/robots/instance/assistant`) is a primary consumer of these tools. Gear uses the same tool contracts for WhatsApp; they are not Gear-specific. Both surfaces call the same attendance backend. Neither the assistant session nor an incoming chat message establishes employee identity or active enrollment.

| Tool | Responsibility |
| --- | --- |
| `attendance_resolve_scan` | Resolve the short-lived branch reference; do not create an identity or punch. |
| `employee_begin_signup` | Start or resume identity verification for this applicant. |
| `employee_complete_signup` | Use backend-verified evidence and policy to link a profile, activate or queue it. |
| `employee_get_my_status` | Return only the caller's enrollment status. |
| `attendance_prepare_punch` | Show the proposed action and request a fresh QR or secure location capture when needed; no write. |
| `attendance_confirm_punch` | Recheck actor, enrollment, evidence and policy; return an idempotent receipt or review result. |
| `attendance_get_my_summary` | Return the active employee's own timesheet and receipts. |
| `attendance_request_correction` | Submit a reason and requested change; never approve or overwrite a punch. |

Verify tool registration and invocation in the instance assistant runtime and, separately, through Gear before enabling its WhatsApp flow. Enforce caller and site scope in the backend on both paths. Authenticate channel events, bind continuations to the actor and operation, and keep credentials, verification codes and exact coordinates out of model input. These self-service tools cannot look up colleagues, read HR dossiers, approve requests or change billing. Use secure web capture when chat cannot meet a policy. Personal web attendance must still work without either assistant integration or a workspace seat.

## 7. Pricing and payroll boundary

Each site plan includes an allowance for active **attendance-only employees**, separate from workspace seats and connection add-ons. Proposed starting quantities for pricing review (not live entitlements):

| Site plan | Attendance-only employees included per site |
| --- | ---: |
| Toolbox | 0 |
| Engine | 10 |
| Foundry | 50 |
| Enterprise / Reactor | 500 |

Proposed add-on: **USD 1/month per additional active attendance-only employee**. Count each employee once per site across branches and channels. At the billing cutoff, add-on quantity is `max(0, active attendance-only employees - included allowance)`. Full members with an active workspace license can use Attendance without consuming this allowance. HR-only profiles and pending, rejected or inactive enrollments do not count. Never implement enrollment as a Team invitation: [pending invitations reserve workspace seats](SITE_LICENSE_LIMITS.md).

In Billing, show included, active and additional employees, the projected add-on charge and the maximum additional quantity authorized by the billing administrator (zero until authorized). Activate within the included allowance without a purchase. Above it, require available authorized add-on capacity, even on simultaneous registrations; otherwise leave enrollment pending for capacity, not pending for identity review. Reconcile billed quantity to actual excess, not the authorized maximum. Preview allowance and charge changes before a plan change. Confirm plan quantities, proration, mid-month deactivation and annual-plan handling before launch.

Payroll preparation starts with **approved time**, not raw scans. Export approved minutes by employee, period, branch and cost center, distinguishing breaks and unresolved incidents. Feed approved inputs into payroll as described below. The attendance price does not imply fiscal issuance fees or bank disbursement services are included.

## 8. Payroll runs, employee receipts and accounting

### Configure once in Human Resources

**Settings → Human Resources → Payroll** is the source of payroll rules. **Payroll → Runs** consumes those rules; it must not maintain a second set of rates. Authorized HR staff configure templates and assign them from each employee's contract section rather than entering amounts again every pay period.

| HR configuration | Required behavior |
| --- | --- |
| Contract templates | Define employer, jurisdiction, contract type (e.g. permanent, fixed-term), pay group, currency, ordinary hours, overtime and leave treatment. Contract type and pay basis are independent: two permanent employees may be paid differently. |
| Contract overtime caps | Set separate optional limits on authorized overtime per workday and per workweek. When both are set, enforce both. Classify overtime under the effective contract and labor rules, then count all overtime across branches toward both totals, including time already above the daily cap. Flag each excess interval once and identify every limit it exceeds. Stricter statutory limits prevail. Keep all punches: neither cap reduces payment owed for work performed. |
| Employee assignment | Set contract dates, hourly rate or fixed salary with its unit (per period, month or year), applicable template and permitted individual overrides. Specify proration for partial periods; a fixed salary is not approved hours multiplied by an inferred rate. |
| Pay calendar | Configure weekly, every-two-weeks, twice-monthly or monthly periods, cutoff, local time zone and pay date separately. Group employees by legal employer, currency and calendar. |
| Earnings, taxes and deductions | Define concepts with eligibility, calculation base, fixed amount, percentage or marginal brackets, thresholds/caps, dependency order and rounding. Distinguish taxable from exempt earnings and employee withholding from employer contributions. Map each concept to an accounting treatment. |

Resolve effective-dated jurisdiction rules, employer defaults, contract template and explicitly permitted employee overrides. Mandatory statutory rules cannot be waived by a lower-level override. Specify whether a concept uses the earning date or pay date under the applicable regime; split earnings at a mid-period rate change. Block overlapping versions, ambiguous assignments, invalid brackets or circular dependencies. Preview the effect on a sample period before publishing a version; record approver, reason and effective date. Configurability does not certify statutory compliance or replace country-specific fiscal issuance.

### Automatic calculation and release

At the calendar cutoff, create one draft per employer, pay group, currency and period from active contract assignments and approved inputs, without rekeying rates or hours. Include employees owed pay for part of the period even if they have since left. Show blocked employees and reasons rather than omitting them. Recalculate affected open drafts when an approved input or applicable rule changes; invalidate stale approvals and show the difference. Replaying a cutoff with unchanged inputs must not duplicate a run. No draft triggers fiscal issuance, ledger posting or a bank payment.

Payroll-authorized settings users also configure the fiscal issuer and mappings to site-owned ledger accounts and cost centers. Preparing a run, publishing rules, approving payroll, issuing fiscal documents and recording payment require explicit permissions; ordinary Attendance or Accounting access does not grant access to individual compensation.

1. **Calculate and review.** Combine approved time with the effective salary basis (fixed or hourly), paid leave, overtime, bonuses, benefits, employee deductions/withholdings and employer contributions. Show quantities, bases, rates, rounding, gross and net per employee. Employer contributions are an employer cost, not an employee deduction. Block approval for missing required inputs, unresolved pay-impacting exceptions or unsupported local rules. Never infer statutory rates from attendance.
2. **Approve and close.** An authorized reviewer approves the employee breakdown and control totals. Freeze the source revisions, rules, amounts and accounting dimensions. Assign stable IDs to the run and each employee statement. Generate documents and journal entries from that snapshot, not browser totals. Track close, document delivery, fiscal acceptance, posting and settlement separately; failures are visible and retryable without rerunning successful steps.
3. **Issue a private payslip.** Generate a downloadable PDF per employee showing employer, employee, period, pay date, currency, itemized earnings/deductions, gross, net and document reference. Label an internal payslip as such: it is neither a sales invoice nor proof of a bank transfer. Offer authenticated self-service access to one's own released slips without a workspace license. A WhatsApp notification may link to sign-in; do not send salary details to Gear or expose a public PDF.
4. **Issue the statutory document where required.** Enable fiscal issuance only for a supported country and issuer. Validate local tax IDs, required fields, signing credentials and issuance deadlines. Submit the prescribed artifact via the authorized integration; retain the official response, identifier, original electronic document and printable representation. For example, Mexico would require a CFDI de nómina with the applicable payroll complement and stamping through the configured provider; a PDF alone is not the fiscal artifact. Do not label it issued until accepted. On timeout, reconcile with the provider before retrying. Handle rejection, cancellation and substitution with linked documents and an audit trail.
5. **Post accrual, then settlement.** Add payroll as a distinct generated source under the [Accounting posting model](ACCOUNTING.md); do not create a customer sale or supplier bill for the employee. On the accrual date, recognize gross wages and employer contributions as expenses, offset by net wages payable and the relevant tax, contribution and deduction liabilities. On the actual payment date, debit the applicable liability and credit bank only for verified amounts paid. Track partial employee payments and later remittances to authorities separately; issuing a slip does not move money.

### Reconciliation and corrections

Feed accrued payroll balances into the [consolidated Accounts Payable view](ACCOUNTS_PAYABLE.md#source-coverage-and-payroll-balances) alongside bills, unpaid expenses and other obligation sources. Keep wages and statutory liabilities distinct: paying employees does not settle tax or contribution liabilities. Use the payroll obligation as the source, not a duplicate bill, expense or payslip. Preserve payroll visibility restrictions in the consolidated view.

Illustrative amounts in one currency, not tax rates: gross wages 1,000; employee withholding 150; employer contribution 80; net wages 850. The accrual debits wage expense 1,000 and contribution expense 80; it credits wages payable 850 and statutory liabilities 230. Paying the employee clears 850, **not** 1,080. The 230 remains payable until independently settled.

Require balanced, version-checked, atomic journal writes keyed to the payroll source and event. Reject missing accounts or closed posting periods without marking the run posted. Reconcile the sum of employee statements to run totals, journal totals by currency and cost center, and outstanding liabilities to dated payments. Keep the private employee detail in payroll and the ledger summary traceable only by authorized users. Correct a closed run using linked adjustments and reversal entries; never rewrite the issued slip, settled cash history or original posting. Actual bank transfer initiation is outside this issuance and accounting scope.

## 9. Acceptance and pilot gates

- [ ] Import then self-register through web or WhatsApp: one verified profile, no duplicate charges or new workspace permissions. Concurrent import and signup produce the same result.
- [ ] Exercise the same self-service tool contracts through the instance assistant and Gear/WhatsApp. The same employee sees the same shift and receipt on both; neither path can read another employee's summary or confirm a punch without the required evidence.
- [ ] Verified domain and mailbox permit autoactivation only under configured assignment and spend rules. Manual applicants cannot punch or access apps, directory or other applicants via UI or API. Approval does not record time retroactively.
- [ ] Two workers can use one live QR; one worker retrying gets one receipt. Expired or revoked display codes cannot confirm on-site punches. Web entry can be closed through WhatsApp under the same exit policy.
- [ ] For each enabled phone login channel, an enrolled worker can complete a live punch with device biometrics; a login code alone, a failed biometric check or a replayed confirmation cannot record a punch.
- [ ] The printed QR permits a punch with an active personal session and an acceptable current location. A signed-out scan prompts for login. A revoked sign, a live-only branch, or denied, stale, inaccurate or out-of-radius location cannot yield a confirmed static punch.
- [ ] Strict and remote checkout, inadequate GPS, lost connectivity, forgotten checkout and a 22:00–06:00 shift produce the configured results without silent deductions.
- [ ] A directory reader cannot recover salary, documents or private fields through API, search, export or Gear. A branch reviewer cannot read another branch or tenant. Terminated employees cannot punch through either channel.
- [ ] A manager transfer takes effect on its specified date, preserves historical shifts and does not change approval rights. Cycles and cross-site parents fail. A departed manager's reports are flagged for reassignment.
- [ ] With 50 included and 250 additional employees authorized, importing 1,000 HR profiles and activating 300 attendance-only employees yields 250 billed add-on units and no new workspace licenses. The first 50 cost nothing extra; employee 301 waits for capacity. Concurrent activations cannot exceed the cap.
- [ ] Payroll exports trace to approved timesheets and corrections. Closing a period prevents retroactive rate changes from silently recalculating it.
- [ ] With caps of 2 overtime hours per workday and 6 per workweek, 2 hours on Monday, 2 on Tuesday and 3 on Wednesday total 7, even across branches. Flag Wednesday's third hour once, with both daily and weekly reasons. One more overtime hour on Thursday exceeds only the weekly cap. Retain all 8 hours; do not truncate pay. Start a new weekly count at the next workweek, not the next pay period.
- [ ] With illustrative HR rules (not statutory rates), 40 approved ordinary hours at 20 plus four overtime hours at 1.5× yield gross pay of 920. A 10% withholding on all earnings yields net pay of 828; a separate 5% employer contribution is 46, not a deduction from the employee. The auto-generated draft, released payslip and accrual reconcile without manual amount entry.
- [ ] A full-period fixed salary of 2,000 remains 2,000 before adjustments; missing clock punches do not convert it to hourly pay. A mid-period hourly rate change applies only to eligible hours from its effective date. Repeating the period cutoff creates no duplicate run, payslip or journal.
- [ ] A closed run produces one private statement per employee and a balanced accrual. In the example above, paying 850 leaves 230 outstanding. Replaying issuance, posting or payment confirmation creates no duplicate document, expense or cash movement.
- [ ] A fiscal rejection or timeout is not reported as issuance or payment. Recovering a failed document does not post the run twice. An employee cannot download another person's statement. A post-close correction preserves the originals.
- [ ] Before enabling statutory payroll: confirm country, legal employer, currency, pay calendar, applicable calculation and document rules with local payroll/accounting specialists; validate provider acceptance, cancellation/substitution and accounting mappings in a test environment.
- [ ] Before pilot: agree on country and labor rules, evidence retention, pricing cutoff and peak shift-change load. Test that load, Gear identity linking and web fallback with the target branch setup; reconcile the first billing cycle before broader rollout.