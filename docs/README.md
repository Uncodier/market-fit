# Repository Documentation

This directory contains operational documentation for the Makinari application.
Use the guides below before relying on older implementation notes.

## Start here

- [Workforce demo walkthrough](WORKFORCE_DEMO.md) — fictional attendance, payroll, ledger and outstanding balances in all three demo workspaces.

- [Workspace screen startup](WORKSPACE_SCREEN_STARTUP.md) — shared access reads, bounded preview coverage, security boundaries and rollout checks.
- [Collection grouping](COLLECTION_GROUPING.md) — compatible list and board views, suggested fields, pagination and action boundaries.

- [Agents and channels review — 2026-11-20](MULTI_AGENT_REVIEW_2026-11-20.md) — original delivery failures, local repairs, offline evidence and the required rollout checks before live routing.

- [Agent reporting hierarchy](AGENT_REPORTING_HIERARCHY.md) — the Supervisor field in agent profiles, ID-based diagram, hierarchy validation and rollout boundaries.
- [Projects performance and contention audit — 2026-11-20](PROJECTS_PERFORMANCE_2026-11-20.md) — selector visibility, bounded cache/query work, timing diagnostics, index evidence and rollout boundaries.
- [Leads list and count performance](LEADS_READ_PERFORMANCE.md) — measured row-policy work, unchanged access rules, single-request totals and rollout checks.
- [Performance report query](PERFORMANCE_REPORT_QUERY.md) — shared SQL aggregates, timeout diagnosis, metric contracts and pending rollout.
- [Chat and Tasks read performance](CHAT_TASK_READ_PERFORMANCE.md) — applied membership-set optimization, access equivalence and verification limits.
- [Workspace RLS completion](WORKSPACE_RLS_COMPLETION.md) — remaining screen membership sets, Robots ownership work, measured results and compatibility limits.
- [Robots read performance](ROBOTS_READ_PERFORMANCE.md) — applied duplicate capability-check removal and remaining ownership work.
- [Robots dashboard and assistant recovery read budgets](ROBOTS_READ_BUDGETS.md) — visible-row summaries, actor and permission scope, recovery indexes and rollout order.
- [Finder selected-person lists](FINDER_SELECTED_LISTS.md) — add selected people,
  create a selected-only list, immediate enrichment and coordinated rollout.

- [Disposable QA execution — 2026-11-16](QA_DISPOSABLE_2026-11-16.md) — fresh repaired schema replay, Temporal startup overlay, exact live-suite outcomes and remaining evidence/cleanup gates.

- [Published installer QA retry — 2026-11-14](QA_RETRY_2026-11-14.md) — exact candidate revisions, successful mail compatibility fix, fresh-schema blocker, test results and cleanup.

- [Disposable QA — 2026-11-14](QA_DISPOSABLE_2026-11-14.md) — current isolated QA execution, authored E2E additions, repairs, maturation evidence and remaining gates.


- [Instance ownership access](INSTANCE_OWNERSHIP_ACCESS.md) — restricted-member RLS, child-resource guards, attribution, local verification and pending rollout.

- [Instance asset loading](INSTANCE_ASSET_LOADING.md) — grouped RLS reads, identity-bound cache invalidation, auxiliary freshness, unknown counts and rollout limits.

- [Imprenta responsiveness](IMPRENTA_PERFORMANCE.md) — isolated card rendering, canvas-only read profiles, deferred panels and graph/log loading boundaries; production profiling remains separate.

- [14035 integration readiness](MERGE_14035_READINESS.md) — route inventory,
  commercial proxy checks, merge preparation and outstanding release gates.

- [Licensing](LICENSING.md) — source-available procurement scope, permitted internal use, commercial licensing requirements and base-license limitations.
- [Module guide](MODULES.md) — consolidated summary of all workspace and public/account
  modules, including procurement/tenders, capabilities, usage and comparative evidence-based maturation scores.
- [Module maturation inputs](MODULE_MATURITY_INPUT.json) and [attributed evidence](MODULE_MATURITY_EVIDENCE.json) — creation sources, static Jest/E2E counts, exact DB aggregates, measured ESLint quality and final composite Meta Score; the module matrix sorts highest to lowest by final Meta Score, with ascending generation supported. Not execution/pass-rate evidence.
- [Module workflows and shared limits](MODULES_WORKFLOWS.md) — cross-module paths,
  completion evidence and maintenance boundaries.
- [Buying and procurement detailed reference](MODULES_PROCUREMENT.md) — suppliers,
  requests, approvals, tenders, rules, minimums, sourcing, quotations/orders,
  settings, maturity and deployment boundaries.
- [Workspace and public commerce detailed reference](MODULES_COMMERCE_AND_ACCOUNT.md) — account tools,
  storefronts, checkout, booking, additive `/home` portal, search, credentials,
  supplier participation, public tenders, legacy buyer routes and public documents.
- [Development](DEVELOPMENT.md) — local setup, scripts, tests, and validation.
- [Architecture](ARCHITECTURE.md) — runtime boundaries and repository layout.
- [Localization coverage and repair](LOCALIZATION_AUDIT.md) — dictionary checks,
  translated surfaces, and remaining hardcoded legacy UI.
- [Security](SECURITY.md) — mandatory controls for auth, data access, payments,
  public links, webhooks, and outbound requests.
- [Database migrations](DATABASE_MIGRATIONS.md) — safe Supabase migration workflow.
- [Conversation automation snooze](CONVERSATION_AUTOMATION_SNOOZE.md) — human-reply pause controls, shared database contract, authorization, realtime behavior and offline checks.
- [Notification CTA compatibility](NOTIFICATION_CTA_COMPATIBILITY.md) — verified entity routes, safe existing action URLs, full-message details and offline regression coverage.
- [Accounts payable](ACCOUNTS_PAYABLE.md) — consolidated supplier bill and expense balances, restricted closed-payroll liabilities, source-specific payment entry and migration requirements.
- [Inventory assistant API](INVENTORY_ASSISTANT_API.md) — authenticated atomic batch/receipt contracts, local tool manifest and external registration boundary.
- [Inventory movements](INVENTORY_MOVEMENTS.md) — Operations screen, read-only sample preview, atomic movement/receipt history, replay protection and migration rollout.
- [Inventory transfer orders](INVENTORY_TRANSFER_ORDERS.md) — internal requisitions, document detail, partial receipts, in-transit custody, differences and reconciliation.
- [Shipment documents](SHIPMENT_DOCUMENTS.md) — private carrier PDFs, packing slips, printer setup and rollout prerequisites.
- [Catalog item sales](CATALOG_SALES.md) — item revenue, variant history, filters, access boundaries and reporting limits.
- [Customer price lists](CUSTOMER_PRICE_LISTS.md) — lead-specific POS, Shop and Marketplace prices, identity, cache isolation and synchronization behavior.
- [Critical flow security rollout](SECURITY_FINDINGS_ROLLOUT.md) — purchase permissions,
  internal webhook visibility, task reordering, and deployment validation.
- [Environment variables](ENVIRONMENT_VARIABLES.md) — configuration by subsystem.
- [Maintenance](MAINTENANCE.md) — dependency, documentation, and release hygiene.
- [SPA navigation reliability](NAVIGATION_RELIABILITY.md) — idle session recovery,
  consent-only document reloads, and middleware lookup deadlines.
- [`specs/context.md`](../specs/context.md) — browser-test routes, roles, targets,
  and data assumptions.
- [E2E execution and evidence](E2E_TESTING.md) — safe suite selection, fixtures,
  run provenance, strict assertions and unresolved live-verification blockers.
- [Assistant turn recovery](ASSISTANT_TURN_RECOVERY.md) — silent status checks after five idle minutes and offline browser coverage.
- [Screen help and suggested Asks](SCREEN_HELP.md) — FAQ source inventory, host-specific tools, selection boundaries and offline checks.
- [Screen tool coverage](SCREEN_TOOL_COVERAGE.md) — reproducible comparison of permission-based and relevance-based placement across the Apps launcher.
- [Robots discovery manifest and offline preview](PLATFORM_DISCOVERY.md) — export public launcher metadata and inspect the virtual Makinari map without a live account.
- [Complementary module read coverage](E2E_MODULE_READS_2026-11-06.md) — Visits and
  low-coverage module journeys, local repairs and production evidence boundaries.
- [Local QA provisioning](QA_PROVISIONING.md) — deterministic disposable fixtures,
  local safety gates, private ownership journal and offline regression tests.
- [Production harness canaries](HARNESS_PRODUCTION_CANARIES.md) — five explicitly
  scoped requirement tests and a read-only local cron observer; separate from browser suites.
- [Existing-app requirement evidence](/Users/prado/Desktop/Proyectos/Uncodie/Code/market-fit/docs/HARNESS_EXISTING_APP_EVIDENCE.md) — realistic `develop` change cases, strict offline evidence evaluation and the remaining live collection prerequisites.

## Integration guides

- [Business and role-based UX personalization](UX_PERSONALIZATION_DESIGN.md) — proposed identity onboarding, site defaults, personal overrides, Complete experience, team experience roles, and staged module-level UX coverage; design only.
- [Business Record schema catalog](UX_PERSONALIZATION_RECORD_TEMPLATES.md) — 92 proposed templates: 52 baseline schemas across 29 business leaves plus 40 operational extensions, with relation keys/cardinality, dependencies and privacy gates; no pack installer.
- [Record verticals and specializations](UX_PERSONALIZATION_RECORD_VERTICALS.md) — workshop and trade subcategories, construction, logistics, agriculture, animal care, professional and other sector packs, selection rules and workflow boundaries; proposed coverage, not onboarding changes.
- [Additional Record schemas](UX_PERSONALIZATION_RECORD_EXTENSIONS.md) — 40 proposed asset/repair, construction, logistics, agriculture, animal, legal/hiring/care, grant, retail and production templates with fields, relations and domain constraints.
- [Record schema technical review](UX_PERSONALIZATION_RECORD_SCHEMA_REVIEW.md) — read-only DB target verification, broken mappings, internal relation and field gaps, access-policy blockers and proposed v1 corrections; no runtime changes.
- [Record schema repair](RECORD_SCHEMA_REPAIR.md) — implemented application guards and form fixes, local relation-admission migration, validation and remaining database/privacy release gates.
- [Record metrics](RECORD_METRICS.md) — generic metric cards, scoped saved observations, date selection, missing-data semantics and verification limits.
- [Sharing Records and category trees](RECORD_MEMBER_ACCESS.md) — read-only previews for team members, descendant inheritance, revocation and rollout prerequisites.
- [Document-only preview baseline](RECORD_MEMBER_PREVIEW_BASELINE.md) — the original document grant, membership revision and release checks before category inheritance.
- [Recoverable Records Trash](RECORDS_TRASH.md) — atomic collection/subtree deletion, selective batch restore, authorization, version conflicts and verified linked-database rollout; browser acceptance remains pending.
- [Records E2E scenarios](../specs/tests/records.md) — isolated native browser and Data API cases, exact QA prerequisites, offline validation and explicitly unverified runtime coverage.
- [Record templates and UX decision trees](UX_PERSONALIZATION_TEMPLATES_AND_DECISIONS.md) — school/clinic starter packs, installation and privacy gates, `/navigation` collection shortcuts, and decision trees for templates, modules, CTAs, names, icons, and copy; design only.
- [Complete business UX catalog](UX_PERSONALIZATION_BUSINESS_CATALOG.md) — all 12 current industries and 29 explicit business leaves with questions, templates, modules, roles, shortcuts, CTAs and helper copy; proposed specification.
- [UX execution decision rules](UX_PERSONALIZATION_EXECUTION_RULES.md) — complete template field registry and deterministic rules for needs, sizes, operating models, roles, module coverage, states, copy and validation fixtures; proposed specification.
- [Marketing Agency and Content Creator modes](UX_PERSONALIZATION_AGENCY_AND_CREATOR_MODES.md) — first-class priority ICP choices, dedicated setup trees, templates, shortcuts, copy, roles and client/publishing boundaries; proposed specification.
- [POS receipt printing](POS_PRINTING.md) — direct USB setup, explicit system printing, transport failures, and PostScript driver troubleshooting.
- [Time zone selection](TIMEZONE_SELECTION.md)

- [Unified account search](HOME_SEARCH.md)

- [Course learning experience](COURSE_LEARNING_EXPERIENCE.md) — shared purchased/demo course player, catalog metadata, progression and media safety.

- [Procurement demo walkthrough](PROCUREMENT_DEMO.md) — local fictional fixtures, navigable buyer screens, safety limits and validation.
- [Tender quotation review](PROCUREMENT_QUOTATION_DETAIL.md) — formal buyer quotation details, supplier information, shared certificates and the single-target read migration prerequisite.

- [Open public tender participation](PROCUREMENT_OPEN_PARTICIPATION.md)

- [Native Rappi and Uber Eats orders](MARKETPLACE_ORDERS.md)
- [Public marketplace sorting and featured rankings](MARKETPLACE_SORTING.md)
- [Shared catalog search consumers](CATALOG_SEARCH.md)
- [Content Creator speech voice/language options](CONTENT_CREATOR_AUDIO.md)
- [Teleprompter playback modes](TELEPROMPTER.md)
- [Content Creator account-specific destinations](CONTENT_CREATOR_DESTINATIONS.md)
- [Agent channel phone numbers](AGENT_CHANNEL_NUMBERS.md)
- [Agent channel activation and billing capacity](AGENT_CHANNEL_ACTIVATION.md)
- [Shared email-domain setup](EMAIL_DOMAIN_REUSE.md)
- [Accounting integrity and rollout](ACCOUNTING.md)
- [Financial due dates and subscription terms](FINANCIAL_DUE_DATES.md)
- [POS inventory availability and backorder markers](POS_INVENTORY.md)
- [POS customer search and offline fallback](POS_CUSTOMER_SEARCH.md)
- [POS cash register shifts and closing history](POS_REGISTER.md)
- [POS checkout conflicts and payment recovery](POS_CHECKOUT_RECOVERY.md)
- [POS soft updates and connection recovery](POS_UPDATE_RECOVERY.md)
- [Location self-service Shop ordering and payment release](SHOP_SELF_SERVICE.md)
- [Catalog category archival](CATALOG_CATEGORY_ARCHIVAL.md)
- [Catalog import and large catalogs](CATALOG_IMPORT.md)
- [Site archival](SITE_ARCHIVAL.md)
- [Site ownership transfer](SITE_OWNERSHIP_TRANSFER.md)
- [Per-site license limits and upgrade dialogs](SITE_LICENSE_LIMITS.md)
- [Instance and requirement deletion](INSTANCE_DELETION.md)
- [Support chat identity](CHAT_IDENTITY.md)
- [Outstand Instagram DM display identity](OUTSTAND_DM_IDENTITY.md)
- [Public social comment conversations and reply context](SOCIAL_COMMENT_CONVERSATIONS.md)
- [Chat intervention delivery and voice/Temporal boundaries](CHAT_INTERVENTION_DELIVERY.md)
- [Lead outbound-call consent editing](LEAD_CALL_CONSENT.md)
- [Lead import segments](LEAD_IMPORT_SEGMENTS.md)
- [Lead invoice balance payments](LEAD_INVOICE_PAYMENTS.md)
- [Public visitor sessions and image delivery](PUBLIC_VISITOR_AND_IMAGE_DELIVERY.md)
- [Embedded application and external tracker diagnostics](EMBEDDED_APPLICATION_DIAGNOSTICS.md)
- [Security resource provenance and display order](SECURITY_RESOURCE_PROVENANCE.md)
- [Location access foundations and activation gates](LOCATION_ACCESS_IMPLEMENTATION.md)
- [Location ACL enforcement, member editor, and rollout](LOCATION_ACCESS_ENFORCEMENT.md)
- [Location ACL review and corrective migrations](LOCATION_ACCESS_REVIEW.md)
- [Commerce RLS planning and POS polling repair](COMMERCE_RLS_PLANNING.md)
- [Order status and concurrent screens](ORDER_STATUS_CONCURRENCY.md) — fresh live reads, mutation races, checkout status preservation and unchanged Send reopening.
- [Resource amplification guards for polling, caches and Realtime](RESOURCE_AMPLIFICATION_GUARDS.md)
- [Report sections and data contracts](REPORTS.md)
- [Demo report data and isolation](DEMO_REPORTS.md)
- [Report exports](REPORT_EXPORTS.md)
- [Automated outreach settings](OUTREACH_SETTINGS.md)
- [Pending ICP mining list selection](ICP_MINING_LIST_SELECTION.md)
- [Daily Standup settings](DAILY_STANDUP_SETTINGS.md)
- [Stripe setup](STRIPE_SETUP.md)
- [Stripe direct licenses](STRIPE_DIRECT_LICENSES.md) — email-based purchases, redemption, transfers, public Payment Links and rollout checks.
- [Stripe sale payment fee policy and rollout](STRIPE_SALE_PAYMENT_FEES.md)
- [Annual Stripe Price provisioning script](STRIPE_ANNUAL_PRICE_SCRIPT.md)
- [Stripe environment variables](STRIPE_ENVIRONMENT_VARIABLES.md)
- [Stripe webhook security](STRIPE_WEBHOOK_SECURITY.md)
- [Stripe sale currency and wallet recovery](STRIPE_SALE_CURRENCY_RECOVERY.md)
- [Stripe sale total payment fee schedule and rollout](STRIPE_SALE_COMMISSION_RATES.md)
- [Subscription invoice settlement and recovery](STRIPE_INVOICE_RECOVERY.md)
- [Late-invoice plan credit audit and recovery limits](LATE_INVOICE_PLAN_CREDIT_AUDIT.md)
- [Monthly credit reset and protected balances](BILLING_CREDIT_RESET.md)
- [No-card 15-day Startup trial](STARTUP_TRIAL.md)
- [Automatic credit top-up rollout](AUTO_TOP_UP.md)
- [Monthly/annual pricing UI and signup preference](ANNUAL_PRICING_UI.md)
- [Site setup launch and safe status feedback](SITE_SETUP_LAUNCH.md)
- [Social network OAuth](SOCIAL_NETWORK_OAUTH_SETUP.md)
- [Content and Outstand deletion](CONTENT_DELETION.md)
- [Content loading and trend-provider availability](CONTENT_RELIABILITY.md)
- [Copywriting templates and test sends](COPYWRITING_TEMPLATES.md)
- [Google authentication](GOOGLE_AUTH_SETUP.md)
- [Magic links](MAGIC_LINKS_SETUP.md)
- [Secure Tokens API](../app/api/secure-tokens/README.md)

Integration guides explain setup details, but the code and migrations remain the
source of truth for implemented behavior. Revalidate event names, routes, and
environment variables before changing production configuration.

## Product designs

- [Experiments: on-demand landing pages](EXPERIMENTS_LANDING_PAGES_DESIGN.md) — proposed AI draft editing, closest-match delivery and versioned publication on customer subdomains.
- [Contracts: signing and commercial activation](CONTRACTS_DESIGN.md) — [local implementation and rollout](CONTRACTS_DESIGN.md#local-implementation-and-rollout), AI authoring, PDF signing, owner-controlled invoices, buyer copies, [Instant/Assistant tools](CONTRACTS_DESIGN.md#instantassistant-robots-ask), [shared components](CONTRACTS_DESIGN.md#shared-components), [existing tables](CONTRACTS_DESIGN.md#existing-tables) and [demo mode](CONTRACTS_DESIGN.md#demo-mode).
- [Recruitment and public Jobs](RECRUITMENT_AND_JOBS_DESIGN.md) — target design and [local implementation](RECRUITMENT_IMPLEMENTATION.md): public applications, interviews, offers, [Employees and HR Contracts](RECRUITMENT_AND_JOBS_DESIGN.md#employees-and-hr-contracts), shared UI, [Instant/Assistant tools](RECRUITMENT_AND_JOBS_DESIGN.md#instantassistant-robots-ask) and [demo mode](RECRUITMENT_AND_JOBS_DESIGN.md#demo-mode).
- [Canvas single-assistant contract](CANVAS_SINGLE_ASSISTANT_CONTRACT.md) — mandatory removal of the second Canvas assistant, direct tool execution and acceptance evidence across web and API. Not an implementation report.
- [Canvas private sources and clip evidence](CANVAS_MEDIA.md) — implemented revision pins, read permissions, worker billing/recovery, offline verification and rollout gates.
- [Canvas implementation and rollout](CANVAS_IMPLEMENTATION.md) — library, editor and Content Creator flows, native Canvas in Robots Ask, private media and local verification. Not a deployment record.
- [Canvas editor and Write On Canvas design](CANVAS_EDITOR_DESIGN.md) — product contract, including the [navigation entry and logo](CANVAS_EDITOR_DESIGN.md#navigation-entry-and-canvas-logo), [automatic object context](CANVAS_EDITOR_DESIGN.md#automatic-object-context) and [assistant tool inventory](CANVAS_EDITOR_DESIGN.md#assistant-tools).
- [Attendance implementation and rollout](ATTENDANCE_IMPLEMENTATION.md) — local enrollment, HR, clock and payroll workflows; links to the branch, identity and assistant contracts and the remaining pilot gates.

- [Employee attendance, organization chart and payroll](EMPLOYEE_ATTENDANCE_AND_ORG_CHART.md) — shared HR records, self-registration, branch QR policies, employee tools for the instance assistant and Gear/WhatsApp, attendance-only pricing, payslips, country-specific fiscal issuance and payroll accounting; proposed requirements.
- [Connected accounts in private Robots Ask](CONNECTORS_PROVIDER_DIRECT.md) — member access on verified, site-isolated accounts, assistant host and tool settings, private receipts, explicit blocks and legacy compatibility.
- [Historical Robots connector catalog reads](CONNECTORS_INSTANCE_CATALOG.md) — saved read-only policies, earlier reporting adapters and rollout history; not provider-direct authority.
- [Connector validation archive](CONNECTORS_VALIDATION_HISTORY.md) — historical offline test results for the initial connector release, not live provider acceptance.
- [Connectors implementation and rollout](CONNECTORS_IMPLEMENTATION.md) — local implementation boundaries, provider attestation/configuration, version-pinned REST execution, migrations and remaining live/deployment gates.
- [Self-service connector onboarding](CONNECTOR_ONBOARDING.md) — on-demand hosted setup, callback verification, and release checks.
- [Connectors and skill-aware discovery](CONNECTORS_ARCHITECTURE.md) — approved target architecture for the native catalogue, connector resources, domain/skill registry and phased rollout; current local coverage is in the implementation guide.
- [Connector resources and delegated access](CONNECTORS_ACCESS_MODEL.md) — per-account resources, member/agent grants and policy intersection. [Scheduled task connector](WORKFLOW_CONNECTOR_CRON.md) covers separately approved, catalog-driven reads across eligible native connectors; general background delegation remains a target contract.
- [Multiple channels and multiple agents](MULTI_CHANNEL_MULTI_AGENT_REQUIREMENTS.md) — independent agent creation, a Channels tab per saved profile and shared assignments in Settings. The [channel integration contract](MULTI_CHANNEL_ROUTE_COMPATIBILITY.md#integration-contract-migrate-callers-before-changing-the-responder) distinguishes saved assignments from live routing and tracks the remaining rollout gates.
- [Procurement implementation](PROCUREMENT_IMPLEMENTATION.md) — local operational routes, security, migration prerequisites, validation and remaining workflows.
- [Inventory replenishment](PROCUREMENT_REPLENISHMENT.md) — SKU/location minimums, draft requisitions, duplicate guards and deployment-gated inventory worker.
- [Procurement repair validation](PROCUREMENT_REPAIR_VALIDATION.md) — review regressions, local PostgreSQL/PostgREST checks and rollout prerequisites.
- [Procurement localization](PROCUREMENT_LOCALIZATION.md) — deep five-language coverage, preserved business data and locale-switch regression checks.
- [Procurement delivery checklist](PROCUREMENT_DELIVERY_CHECKLIST.md) — full agreed scope tracked independently of route availability.
- [Procurement UI reuse](PROCUREMENT_UI_REUSE.md) — prescribed screen references, shared components, verification evidence and visual acceptance limits.
- [Procurement settings and rules](PROCUREMENT_POLICIES_DESIGN.md) — direct purchases and tenders, net thresholds, cumulative requirements, human/AI approvals, supervisor exceptions, urgent presets and deadlines; design only, with remaining decisions tracked explicitly.
- [Team Settings location-scoped access](LOCATION_ACCESS_DESIGN.md) — target restricted-location model and module matrix; implementation, supported boundaries, limitations, and deployment steps are in the enforcement guide.
- [Suppliers, procurement, tenders, and the unified account portal](/Users/prado/Desktop/Proyectos/Uncodie/Code/market-fit/docs/PROCUREMENT_AND_TENDERS_DESIGN.md) — broader target model and UX references; current implemented slices and remaining scope are in the procurement module guide, not inferred from this design.
- [Procurement certifications and tender evidence](PROCUREMENT_CERTIFICATIONS_DESIGN.md) — target evidence/assessment model; personal credentials and selective revision sharing have implemented slices, while AI/issuer verification and organization authority remain incomplete.

## Architecture reviews

- [Optional OpenRouter BYOK implementation](OPENROUTER_BYOK_IMPLEMENTATION.md) — connection setup, automatic/manual selection, consented image verification, protected proxy and durable customer routing; deployment and real-provider acceptance remain gated.
- [OpenRouter integration design](OPENROUTER_INTEGRATION_DESIGN.md) — dual-path proposal preserving current global providers while enabling customer-funded OpenRouter model selection and execution; compatible direct-provider adapters, including media, are required scope, with successful live image verification before enablement.
- [External API authentication audit and remaining authorization debt — 2026-09-30](API_AUTH_AUDIT_2026-09-30.md)
- [Local QA repair and live-test blockers — 2026-09-29](QA_REPAIR_2026-09-29.md)
- [Static analysis repair — 2026-09-29](STATIC_ANALYSIS_REPAIR_2026-09-29.md)
- [Redis/Upstash availability and self-amplification audit — 2026-09-20](REDIS_UPSTASH_AVAILABILITY_AUDIT_2026-09-20.md)

## Implementation notes

The following documents record specific implementations. They are useful
background, not canonical architecture or security policy:

- `HTML_CLEANING_SOLUTION.md`
- `LOGGING_SYSTEM.md`
- `NAVIGATION_HELPERS.md`
- `PERFORMANCE_OPTIMIZATIONS.md`
- `REFRESH_PREVENTION_IMPLEMENTATION.md`
- `RLS_SECURITY_FIX.md`
- `WEBHOOK_IDEMPOTENCY.md`
- `WORKFLOW_RESPONSE_DETECTION_EXAMPLE.md`

Some implementation notes predate the current code. When they conflict with
tests, timestamped files in `supabase/migrations/`, or the current
implementation, follow the latter and update the note in the same change.

`WORKFLOW_WEBHOOK_INTEGRATION.md` and
`WORKFLOW_RESPONSE_DETECTION_EXAMPLE.md` are explicit retirement markers for a
route that no longer exists. Keep them only while external links may still
reference those paths.

## Documentation conventions

- Write repository documentation and code examples in English.
- Prefer links to source files over copied implementation blocks.
- Document commands exactly as they appear in `package.json`.
- Never include real credentials, customer data, internal access tokens, or
  production-only URLs that are not already public configuration.
- Date-sensitive implementation notes should identify the migration or source
  file that establishes the behavior.
- Update this index when adding, renaming, or retiring a guide.
