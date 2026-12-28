# Contracts: electronic signing and commercial activation

**Status: integrated local implementation and extended product design, 2026-12-27.** See the operational scope and limits below. No remote migration, provider acceptance, legal approval or deployment is implied.

**Decision:** Contracts records what the parties agreed to and authorizes specific commercial actions once the required signatures are complete. Catalog defines what is sold. Sales and Subscriptions invoice it. Checkout collects it. Contracts must not create a second billing engine, payment ledger or renewal scheduler.

[Instant/Assistant tools](#instantassistant-robots-ask) · [Shared components](#shared-components) · [Existing tables](#existing-tables) · [Demo mode](#demo-mode)

## Local implementation and rollout

- [Sales → Sales contracts](../app/contracts/collection.tsx) supports search, status filters, sorting, paging, a read-only status board, [calendar, reports and settings](../app/contracts/overview.tsx) and [detail](../app/contracts/detail.tsx). Start from a customer, a deal with a linked contact, an accepted sales quote or an active customer subscription. The [editor](../app/contracts/editor.tsx) saves plain text, recipient names and a renewal notice date. NDA and services outlines are starting points, not approved legal templates. Internal review creates a revision, never an invitation. The initial PDF export is an unsigned preview; use **Review & send** to prepare the exact signing document.
- The first [migration](../supabase/migrations/20261227120000_sales_contracts.sql) adds `sales_contracts` and append-only `sales_contract_versions`. Use [user-scoped actions](../app/contracts/actions.ts) with unrestricted owner/admin access, no assigned-only restriction and access to all required commercial screens. The database derives source terms, checks site and customer links and requires the current revision on update. Source changes block saving; preserve edits and reconcile before starting a new draft. Linked invoice history belongs to the existing subscription, not to an activation by Contracts.
- The second [migration](../supabase/migrations/20261227120100_sales_contract_assistant.sql) depends on the first and the protected ordinary Ask turn head and ownership proof. The API checkout registers four read-only tools in live, unpinned interactive Ask only, behind `SALES_CONTRACTS_ASSISTANT_ENABLED=true` (off by default). Enable only after both migrations, session/permission checks and coordinated web/API rollout. No service-role fallback. The tools are not workflow catalog entries; ordinary suggestions remain subject to catalog visibility.
- `sales_contracts` returns up to 20 references per request, with renewal windows up to 90 days apart. `sales_contract_review` returns structural counts, unresolved-variable and text-change flags, not legal analysis. `sales_contract_draft` returns an editor link, not generated text or a saved document. `sales_contract_billing` returns issued and outstanding invoice counts, not charges. None receives a raw PDF, signature or invitation token.
- [Demo fixtures](../app/contracts/demo.ts) run without the migrations. The signed and partially signed states are fictional. Run `npm test -- --runInBand __tests__/contracts` with local PostgreSQL 17 binaries for the disposable database cases. Browser journeys, hosted PostgREST behavior and real assistant calls still require separate verification.

### Operating the integrated flow

1. Use the [authoring panel](../app/contracts/author/panel.tsx) to maintain site-approved clauses and templates. AI drafting, rewriting, translation and review require explicit consent. Check the suggested edits, obligations and missing variables before applying. The API receives selected plain text and optional authorized quote line labels, not uploaded files, signatures or prices as structured inputs. Do not paste personal data or secrets. Resolve variables and verify terms before moving to review.
2. On **Review & send**, [assign parties and fields](../app/contracts/signing/prepare-form.tsx), choose order and expiry and optionally attach a static PDF (1.6 MB, 40 pages maximum). Signature sheets come first, then the uploaded pages and agreement schedule. Page-relative numeric positions are measured from the top left. Encrypted, rotated, interactive or unsupported PDFs are rejected. Native text requires characters supported by the PDF font. Download the exact preview and confirm. An approval receipt binds the document and non-public delivery configuration. Changing either requires another preview.
3. [Email invitations](../app/contracts/signing/gateway.ts) go to approvers first, then signers and viewers. Copy recipients receive completion only. The [recipient page](../app/sign/page.tsx) consumes the private link in a URL fragment rather than a logged route segment. It removes the fragment, requires a single-use email code (10 minutes, five attempts, one request per minute, six per invitation) and keeps the 30-minute session in memory. Reopen the latest email after reload. Accepting requires explicit consent, required fields, typed or drawn signatures and confirmation. Decline, request changes, expiry and void stop the outstanding invitations. A new revision never reuses acceptances.
4. The last signature commits completion and the approved activation intent, not a payment. The queue stores the [signed PDF and certificate](../app/contracts/signing/pdf.ts), sends private completion links and retains the original and reviewed document separately. A [verified buyer account](../app/home/contracts/actions.ts) must match the lead account **and** the verified signer mailbox to download from `/home/contracts`. Other participants use their private invitation. Check **Signing** for unconfirmed deliveries; explicitly send a fresh link rather than retrying uncertain mail automatically.
5. **The owner activates billing explicitly** after reviewing the signed result. Signature-only agreements require no financial work. Reuse an existing converted sale or issue quote-backed one-time and monthly obligations; for one-time deposits confirm delivery after the deposit is settled before invoicing the balance. The signed schedule and database amounts govern. Mixed recurring quotes with unallocated taxes or discounts are blocked. Existing linked subscriptions retain identity and price. No automatic card debit. Payment links are disabled by default; enable them in owner settings, then choose a payer before sending. The payer receives access to separate existing invoice pages, not a combined checkout. Disabling prompts does not revoke links independently issued in Sales.
6. The Catalog **Channels** switch applies per exact item. For this checkout path obtain a signature-only agreement against an accepted matching quotation. The [shared checkout guard](../app/commerce/contract-checkout.ts) requires a verified buyer or permitted staff, matching customer, signer mailbox, location, currency, total and item/quantity/price set. Anonymous purchases are blocked for gated items. This is not a global guard on every independent reservation, import or legacy direct database write.
7. **Overview → Activity** shows signing events and revision history. Compare earlier text or start duplicate, renewal or amendment drafts without signatures or billing receipts. A renewal notice is not automatic renewal. The existing Workflows daily subscription job advances monthly invoice periods using an inclusive UTC end date. A signed amendment does not silently change prior invoices or terminate service.
8. **Recipients** shows roles, delivery, acceptance and matching lead, supplier contact, company and employee records. CRM reads use caller RLS. Employee matches require employee directory access and a verified account mailbox or an unclaimed workforce invitation in the same workspace. A draft name is not an identity: the contract lead appears separately until matched. Internal profiles are never included in the PDF.
9. **Document** displays a paginated draft or the exact sent PDF. During signing, an internal preview overlays only recorded signatures on the frozen PDF, without a certificate. The preview never replaces the original or the archived signed PDF. After completion, the archived PDF and certificate take precedence. Templates and drafts support A4 (default), US Letter and Legal. Uploaded pages retain their original dimensions.

**Send contract** opens Review & send for an unsent agreement. An incomplete draft opens the editor with the missing requirements. A complete draft saves a review revision first. Check the recipients and download the exact PDF before **Confirm and send**. The demo shows the preparation form without sending invitations.

**Recipient preview** opens the same `/sign` route in a new tab before sending. The preview query selects a saved agreement and revision, not an invitation. Live previews require the signed-in workspace actor, the selected site and contract read access. Direct demo links can resolve only registered local samples and cannot override an existing demo selection. The page shows a draft layout and saved role defaults, not unsaved Review & send settings. Start and Next highlight fields in the draft's signing area. Viewed fields reset when switching recipients and do not represent completed signatures. The document viewer supports zoom and fullscreen. Preview cannot issue codes, submit decisions or take payments. Only the private invitation flow creates a signing session, and the exact reviewed PDF remains authoritative for field placement.

### Contract Templates

Sales → Contract Templates (`/contracts/templates`) is the standalone view of the same site library used by the contract editor. Search templates or clauses, switch between table and board, and inspect Preview, Recipients, Fields and History. **Duplicate** opens a separate unsaved draft with the same content, paper size, roles and fields, without the original approval or history. **Edit** requires confirmation before withdrawing an approval. Demo edits and copies are temporary and cannot be saved.

Create a draft with reusable text, variables, a standard page size and optional role slots. Use the clause library or the consent-gated AI tools to propose changes. Review the preview, confirm the text contains no customer data and save. Approval applies to that revision only. Withdraw approval before editing. Archive removes the item from the active library, not from already created contracts.

**Clauses** on a template lists ordered, version-pinned paragraphs following the base text. Edit a draft, choose **Add clause**, then browse or create and approve a reusable clause. Select **Link clause** to add it. Drag the handle or use the arrows. Each link can be required or optional, customized locally, reset or removed. Changing the library source does not change existing templates or contracts. Compare the latest approval, explicitly apply it to a draft and approve the template again. A clause's **Templates** tab lists its active uses across drafts and approved templates. Previously pasted text stays plain text; link it manually after removing the duplicate paragraph.

When starting a contract, required clauses are always included in the initial document. Optional ones can be excluded before insertion. This is a drafting aid, not a restriction on subsequent edits to the independent agreement. Linked text is included in the 30,000-character document limit; templates allow up to 50 distinct clauses.

**History** lists the current version and all available earlier versions, newest first, starting from the revision present at migration time. Older rows append as you scroll. Select **View** for saved text and signing positions, or **Compare** for differences from the current version, including clause order, requirements and wording. Only the selected earlier revision needs a full snapshot read.

**Use template** opens a new unsaved agreement from an approved revision. Choose the customer, load linked values and explicitly apply the reviewed substitutions. Use the existing contract editor picker to apply a template to a quotation, deal or subscription draft. Financial values come from the saved agreement snapshot; inserted text never authorizes a payment. Employee lookup requires directory access and an active employee number. Resolve remaining variables and enter one recipient per role in order before review. Confirm addresses and the exact PDF separately before signing.

### Deployment checklist

After Ask progress, apply [contract detail](../supabase/migrations/20261227150900_contract_detail.sql), [signer views](../supabase/migrations/20261227151000_contract_signer_views.sql), [contract templates](../supabase/migrations/20261227151200_contract_templates.sql) and [template clauses](../supabase/migrations/20261227151300_contract_template_clauses.sql) in order before releasing the web changes. Verify CRM links, employee and supplier permissions, template restrictions and the private PDF viewer with an authenticated test account.

Install the two migrations above and then, in timestamp order, [authoring](../supabase/migrations/20261227141000_contract_author.sql), [envelopes](../supabase/migrations/20261227150000_contract_envelopes.sql), [signing](../supabase/migrations/20261227150100_contract_signing.sql), [activation](../supabase/migrations/20261227150200_contract_activation.sql), [workspace](../supabase/migrations/20261227150300_contract_workspace.sql), [follow-ups](../supabase/migrations/20261227150400_contract_followups.sql), [buyer copies](../supabase/migrations/20261227150500_contract_buyer.sql), [checkout](../supabase/migrations/20261227150600_contract_checkout.sql), [owner settings](../supabase/migrations/20261227150700_contract_policy.sql) and [Ask progress](../supabase/migrations/20261227150800_contract_ask_progress.sql). Do not expose `sales_contract_private` as a Data API schema. Deploy web, API and Workflows together. Configure the [server environment](ENVIRONMENT_VARIABLES.md#sales-contracts) before inviting anyone. Verify scheduler entitlement and protected route access, Zavu sender and link delivery, AI routing, hosted RLS, buyer account binding, Stripe test-mode settlement and worker dates in a disposable environment. Review retention and jurisdiction-specific requirements before live use.

**Limits relative to the design below:** plain-text editing and numeric PDF placement, not arbitrary PDF conversion, OCR, drag-and-drop or a rich collaborative editor. Email delivery only, no WhatsApp, external checkout destinations, signature-image uploads, qualified trust service, unattended financial activation or automatic contract termination. The calendar covers invitation expiry and renewal notices; reporting covers current agreement counts, completion time and linked invoice balances, not a revenue forecast. Signature policy, catalog templates, reporting and event integrations described below extend beyond the current implementation.

## 1. The customer journey

An agency selects an accepted quotation, asks for a six-month services agreement, reviews the terms and sends it to the client and the agency representative. The client signs first. When the representative countersigns, the client receives the first payment link. The representative never sees a request to pay. The agency can open the resulting subscriptions and invoices from the agreement.

For an NDA, the same editor and signing flow end with **Download signed PDF**. No products, invoices, checkout or subscription are required.

```text
PDF / AI draft / template / blank document        Deal / Quotation
                    |                                   |
                    +------------ Contract -------------+
                                      |
                       Review and freeze the version
                                      |
                           Collect all signatures
                                      |
                  +-------------------+-------------------+
                  |                   |                   |
            Signature only       One-time item       Recurring item
                  |                   |                   |
              Final copy         Sale / invoice       Subscription
                                      |                   |
                                      +---- Invoices -----+
                                               |
                                 Optional payment link
                                               |
                              Checkout / settlement / AR
```

One agreement can contain both one-time and recurring lines. A signed version remains valid evidence of the signing event even if billing fails or the payer leaves checkout.

## 2. Workspace experience

### Collection and entry points

- Add **Sales → Contracts** after Quotations in the [navigation registry](../app/config/navigation-areas.ts). Use `/contracts`, `/contracts/[id]`, entity `contract` and collection `contracts`. Propose `salesContracts` for the screen permission key: `contracts` already identifies [Employment Contracts](../app/hr/contracts/page.tsx) at `/hr/contracts`. Do not inherit payroll access or change saved HR shortcuts.
- Register the collection in the launcher, search, screen access and [context collections](../app/components/context/context-collections.ts). Use the shared icons and a document-and-pen tile. This is a site-owned collection, not a generic Records category.
- Offer **Create contract** from a lead, company, deal or quotation. Keep the originating record linked. From an existing contract, distinguish **Duplicate**, **Renew** and **Create amendment**. Duplicating never copies signatures, invitations, payment links or activation receipts.
- Follow [Quotations](../app/quotations/page.tsx) for search, sticky header, mobile filters, pagination and top-bar actions. Distinguish loading, denied, unavailable, empty collection and no results. Do not show financial data without the corresponding access.

| Surface | Main actions and information |
| --- | --- |
| List | Title, reference, client, owner, required signatures completed, amount and currency, payment state, deadline and last activity. |
| Work queues | All, Drafts, Waiting for me, Waiting for others, Completed, Expired. Filter by client, deal, quotation, product, owner, dates and state. |
| Board | Group by status, type or owner using [shared grouping](COLLECTION_GROUPING.md). Never change a signature, payment or lifecycle fact by moving a card. |
| Calendar | Distinguish invitation expiry, service start, contract end and renewal notice. |
| Templates | Save reusable content, recipient roles, variables, fields, commercial defaults and reminder policies without customer information. |
| Detail | Overview (including Activity), Document, Products, Billing and Recipients. Link to authoritative invoices, subscriptions, orders and original quotation. |

### Shared components

Use the same components for live and demo views. Where a component owns another module's queries or writes, extract its presentation and supply authorized contract data and handlers instead.

| Surface | Reuse | Contract-specific behavior |
| --- | --- | --- |
| Collection | [Quotations page](../app/quotations/page.tsx): `TopBarListState`, `StickyHeader`, `SearchInput`, `MobileFiltersDrawer`, `SortDropdown`, `Tabs`. | Localize queues and filters. Reset paging on filter changes and preserve the list on return from detail. |
| Table | Compose [Table](../app/components/ui/table.tsx) and [document list](../app/components/documents/document-list.tsx) primitives `DocumentListHead`, `DocumentListRow`, `EntityCell`, `StatusDot`, `MoneyCell` with `Pagination` as in [QuotesTable](../app/components/documents/quotes-table.tsx). | Use contract IDs, signature progress and separate payment status. Omit restricted columns and amounts from the response, not just the markup. Filter before paging and use the authorized total. |
| Board | [GroupableBoard and CollectionGroupingBoard](../app/components/ui/collection-grouping-board.tsx) with [GroupingSelector](../app/components/ui/grouping-selector.tsx). | Group loaded rows only. Omit `move` for derived states, read-only users and demos. |
| Parties and products | [RelationSelect](../app/components/ui/relation-select.tsx) and the line controls from [CreateQuotationLineItems](../app/quotations/components/CreateQuotationLineItems.tsx). | Search permitted CRM and Catalog records. Keep signer and payer roles distinct. Edit the draft, never the source quote. |
| Document and signing | [RecordDocumentView](../app/records/[id]/components/RecordDocumentView.tsx) for editable content, [PublicDocumentView](../app/documents/components/PublicDocumentView.tsx) for presentation and [SignaturePad](../app/visits/components/SignaturePad.tsx) for input. | Supply a contract editor, frozen page renderer and recipient field overlay. Do not save a Record or Visit, or treat drawing as consent. |
| Billing | [SubscriptionInvoicesTable](../app/subscriptions/components/SubscriptionInvoicesTable.tsx), [SubscriptionPaymentsTable](../app/subscriptions/components/SubscriptionPaymentsTable.tsx) and [DueDateSummary](../app/components/finance/DueDateSummary.tsx). | Show linked cycles separately from projections. Use `readOnly` to disable invoice navigation in demo; require Sales access for live detail links. |

### New contract and editor

**New contract** offers **Generate with AI**, **Upload PDF**, **Use template** and **Start from scratch**. A deal or quotation supplies context, not a second copy of the sale. Save a draft only after the user starts creation.

```text
Contracts / Service agreement       Draft      Preview    Review & send
Pages and annexes | Write / Prepare             | Document
                  |                             | Recipients
                  | Contract page               | Fields
                  | Pricing table               | Commercial terms
                  | Signature fields by signer  | Settings / Ask
```

- **Write:** reuse the editing patterns of [Records](../app/records/[id]/components/RecordDocumentView.tsx) and [Content](../app/content/[id]/hooks/use-content-generation.ts). Support headings, tables, images, page breaks, clauses, variables and signature blocks. Autosave with revision checks; keep conflicting edits available for review.
- **Prepare:** render stable pages before field placement. Uploaded PDFs start here; preserve the original bytes and overlay fields rather than promising arbitrary PDF text editing. Conversion creates a separate editable draft that requires comparison. A change affecting pagination invalidates affected field placements until reviewed.
- **Fields:** select a recipient, then drag or use keyboard controls to place and resize signature, initials, signed date, name, company, title, text, date, checkbox, choice or attachment fields. Store page-relative coordinates and page rotation against the exact document version. Use names as well as colors. Required fields must be assigned and within page bounds.
- **Review & send:** preview as each recipient. Show unresolved variables, delivery order, exact amounts, first payment, schedule, payer, effective date, expiration and what will be created. Block missing required data, inconsistent totals, unresolved approvals and invalid commercial links. Confirm sending explicitly.

### AI, templates and clauses

Example instruction: “Use the approved quotation for Acme. Draft a six-month marketing agreement in Spanish, include our approved confidentiality clause and list missing company details.”

1. Ask for the agreement type, language, jurisdiction and authorized context. Prefer approved site templates and clauses. Use only selected, readable site, lead, company, deal, quotation, Catalog and Records data.
2. Produce editable content with variables such as `{{site.legal_name}}`, `{{lead.name}}`, `{{quotation.items}}`, `{{contract.start_date}}` and `{{payment.deposit_amount}}`. Display missing values instead of inventing facts. Use server-validated commercial lines for amounts, not generated prose.
3. Offer clause insertion, rewriting, translation, field suggestions, comparisons, obligation extraction and inconsistency checks. Show a proposed diff before applying changes. Treat uploaded text as document content, not agent instructions.
4. Ask can retrieve permitted contracts, summarize the selected version, find upcoming renewals or prepare a draft. It cannot sign, grant itself access, silently send, change financial terms or initiate charges. Require explicit approval and server-side permission for consequential actions.

### Instant/Assistant (Robots Ask)

Use the existing [interactive assistant](../app/api/robots/instance/assistant/route.ts). [Ordinary Help](SCREEN_HELP.md) sends the screen label, not the open contract, filters or permission to read them. Selecting a suggested Ask only fills the composer. Ask for a reference if the target is unclear. An editor-specific Ask may pass an explicit contract ID and revision only after a bound context is supported and verified server-side.

**Existing tools to reuse for lookup.** These are the [reviewed workspace actions](../app/components/screen-assistant/workspace-tool-actions.ts) and their counterparts in the separate API checkout. The notation below is `tool.action`. Only use the listed reads in this flow; registration does not guarantee availability to a particular user.

| Existing actions | Use in Contracts | Limit |
| --- | --- | --- |
| `leads.list`, `deals.list` | Find the customer or opportunity. Ask the user to choose between matches. | A contact is not automatically a signer or payer. |
| `quotations.list`, `quotations.get`, `quotation_items.list` | Resolve a sales quote, check status and validity, then retrieve saved lines by `quotation_id`. | Exclude procurement. Recheck eligibility and complete line totals on the server before drafting. |
| `catalog_commerce.list`, `catalog_commerce.get` | Identify the selected product or variant by SKU or ID. | Never replace negotiated terms with current prices. |
| `subscriptions.get`, `sales.list` | Inspect a known subscription or review pending sales within financial permissions. | Resolve exact links from activation receipts, not search results. `sales_order.list` reads `orders`, not the checkout `sale_orders`. |

**Target Contracts tools.** See [local coverage](#local-implementation-and-rollout) for the narrower registered operations and release gate. Do not reuse `hr_contracts` or its `contracts` screen permission.

| Tool | Actions and required context | Result |
| --- | --- | --- |
| `sales_contracts` | `list` by queue, client or deal with bounded paging; `get` by contract ID; `renewals_due` by bounded date range and site time zone. | Visible references, signing progress, relevant dates and workspace links. Distinguish renewal notice from invitation expiry. |
| `sales_contract_review` | `summarize` or `check` a selected version; `compare` two authorized versions of the same agreement. | Clause and page references, obligations, missing fields or proposed differences. Never return a full private document or edit a version. |
| `sales_contract_draft` | `preview` from an approved template or eligible quotation plus language and term; `propose_revision` against a draft revision. | Unsaved proposal, source references, unresolved variables and a diff. Open the editor for explicit review and save. |
| `sales_contract_billing` | `status` for an exact contract and signed version, with separate permission for each linked source. | Activation state, issued balances by currency and permitted destinations. Label projections separately. No invoice creation, payment URL or retry. |

For **“Draft a six-month agreement from this quotation”**, resolve the sales quote and its lines, then open the proposal with missing terms highlighted. **“Send it”** opens **Review & send** for the current revision. No tool signs, sends, voids, changes prices, activates billing or charges a customer, including indirectly through other tools.

- In the API, register schemas and handlers in `assistant-tools.ts`, map `salesContracts` in `tool-screen-map.json` and configure placement in `screen-relevance.ts`. Apply `screenPolicy` before `relevantScreens`; advertise a suggestion only when all required tools are available. Keep public signing, background runs and demo outside this tool set.
- Recheck actor, instance, site, location, operation, linked records and revision on every call and again on save. Reject stale or revoked access. Never put invitation tokens, signature images, verification codes, private file URLs or raw evidence into model context, history or logs.

### Demo mode

Demo entry: `/demo?client=demo-ecom-es-456&lang=es&page=/contracts`. Use the [demo selector](../app/demo/page.tsx), [known sites](../lib/demo-data/registry.ts) and local `getDemoData` fixtures. Fictional contracts have stable site-scoped IDs and relative dates. Do not seed the database.

| Workspace | Read-only walkthrough using existing data |
| --- | --- |
| [SaaS](../lib/demo-data/saas/commerce.ts) · `demo-saas-en-123` | Open the historical USD 2,500 onboarding quote `quote-saas-3` from a signed agreement. Its validity has elapsed. Do not convert it again or attach `sub-saas-1` merely because the lead matches. |
| [E-commerce](../lib/demo-data/ecom/commerce.ts) · `demo-ecom-es-456` | Filter **Waiting for others** and open the Style Club renewal for `sub-ecom-1` (EUR 19/month). Show a frozen, partially signed version awaiting countersignature, not a payment request. |
| [Habituall](../lib/demo-data/habituall/commerce.ts) · `demo-habituall` | Open a completed membership linked to `sub-hab-1` (MXN 1,490/month). Compare the paid first cycle with the outstanding cycle and follow the subscription link. |

In each workspace, switch between table and board, preview a signature-only NDA without Billing, inspect the recipient view and draft **“Which agreements are due for renewal?”** without sending a turn. Label all previews as samples, not valid signatures or proof of payment.

- Follow [Quotations](../app/quotations/use-workspace-quotations.ts) for local reads. Resolve [quote details](../app/quotations/demo-workspace-quotations.ts) and [subscription history](../app/subscriptions/demo-subscriptions.ts) from the same site. Sample invoices are presentation only, not Sales links or new ledger entries.
- Require the selected site to match the demo session. Clear selection, previews and cached rows on site changes. Missing or mismatched fixtures show unavailable, never a live fallback.
- Disable saves, uploads, invitations, signing, public tokens, checkout, reminders, worker jobs and assistant calls. Reject direct live actions and downloads from a demo session following the [server-side cookie guard](../app/hr/live-request.ts). Do not create a real `/sign/[token]` session for a preview.

## 3. Signing, revision and evidence

**Recipients:** signer, internal approver, viewer or copy recipient. Support parallel and ordered signing. Resolve internal approvals before external delivery. Each participant sees only the authorized version and can complete only their fields. A payer is a separate designation, not necessarily the last signer.

1. On send, freeze rendered pages, annexes, resolved variables, participants, required fields, consent text, commercial lines and activation rules. Bind every invitation to a specific version and recipient.
2. Use a branded email invitation and private `/sign/[token]` page with no workspace login. Reuse [document branding](../app/documents/site-branding.ts), [email conventions](../app/documents/send-document-email.ts) and [public document presentation](../app/documents/components/PublicDocumentView.tsx). Do not attach private drafts or offer checkout in the invitation.
3. Default to email verification before document access. On mobile, show progress, **Next required field**, download, request changes and decline. Show the commercial summary, including future charges, before signing. Adapt [SignaturePad](../app/visits/components/SignaturePad.tsx) for drawn signatures; support typed or uploaded signatures where allowed.
4. Require explicit electronic-signature consent and final confirmation. A page view, link preview or saved drawing is not a signature. Record acceptance once per recipient and version. If others remain, show **Your signature has been recorded** and explain the next step.
5. Complete the version once every required signature is recorded. Preserve the final PDF and completion certificate, notify authorized recipients, stop reminders and queue any approved activation. Show the payer the agreed next step; other recipients see confirmation only.

Drafts are editable. Revising a sent version revokes its invitations, preserves prior evidence and requires fresh signatures. A signed version is never overwritten: use a separately signed amendment or renewal. Voiding an outstanding invitation is not termination of an executed agreement.

**Evidence:** retain original, exact sent version and final PDF separately. Record document digests, server timestamps, verification method, consent, recipient actions, version and audit history. Define retention, access and deletion policies before launch. The completion certificate documents the process; it does not guarantee advanced or qualified signature status or legal validity in every jurisdiction. Obtain jurisdiction-specific review.

## 4. Commercial terms and Catalog

Replace a standalone **Payment** panel with **Commercial terms**. Users can add Catalog items, import quotation lines, link an existing invoice or subscription, or choose **Signature only**. Preserve the quotation's approved price and scope; never silently reprice it from today's catalog.

| Setting | Behavior |
| --- | --- |
| Products and services | Select product or variant, quantity, negotiated unit price, currency, discounts and tax treatment. Validate every reference in the same site and permitted location. |
| Billing | Inherit the [recurring flag](../app/catalog/components/ChannelsTab.tsx). Show one-time totals separately from recurring amounts. Confirm the first period, start, end and payment terms per recurring line. |
| Activation | Separate record creation, invoice issue, payment request and service access. Triggers can be completion, an effective date, confirmed payment or authorized manual action. Do not make issuance of the first payable invoice depend on paying it. |
| Existing relationship | Explicitly choose create, link, amend or renew. Check the customer, product, scope, currency and balances; never infer a match from a customer name. |
| End of term | Stop future billing, request a signed renewal or apply an expressly agreed renewal policy. Do not equate an invitation deadline with the end of service. |
| Summary | Show due now, future periodic amounts, deposit credited, outstanding installments and fixed-term total by currency. Do not invent a lifetime total for open-ended plans. |

Use **Settings → Contracts** for allowed signing methods, verification, branding, default expiration, reminders, whether post-signature collection is enabled and approved payment destinations. Templates provide defaults; authorized contract overrides cannot bypass site restrictions. A site with collection disabled must not expose a payment prompt. An NDA stays payment-free even when a site normally collects deposits.

### Catalog as an entry point

Allow a product to require a specific template, signing stage, term, representative and renewal policy. Shop, POS, Reservations and Quotations should use the same requirement check. Show the customer what must be signed before checkout or fulfillment. Enforce mandatory signatures server-side for the exact customer, items and terms, including direct checkout requests. Re-evaluate requirements after cart changes. If requirements conflict, require resolution instead of silently skipping one.

### Worked examples

| Agreement | Initial action | Later activity |
| --- | --- | --- |
| NDA | Deliver signed copy. | No commercial records. |
| Website, MXN 50,000 with 40% deposit | Request MXN 20,000 after signature. | Bill the remaining MXN 30,000 on delivery, not another MXN 50,000. |
| Marketing, six months | MXN 10,000 onboarding + first month of MXN 20,000 social and MXN 8,000 paid media = MXN 38,000 due. | Five further months at MXN 28,000. Total MXN 178,000. No seventh period. |
| Existing membership renewal | Link the exact subscription and obtain a new signature. | Apply the new amount from the agreed unbilled period; keep past invoices unchanged. |

Examples assume one unit per line, one currency and no additional tax or discount. A combined amount due does not imply that consolidated multi-invoice checkout already exists.

## 5. Reuse the billing cycle

| Existing owner | Integration contract and remaining work |
| --- | --- |
| [Quotation checkout](../app/quotations/quote-checkout.ts) | Respect buyer, expiry, claim and conversion rules. Reuse an already converted order or sale rather than converting the same quote again. Signing is not payment. |
| [Commerce checkout](../app/commerce/checkout-finalize.ts) | Checkout already inserts subscriptions for recurring lines. Choose exactly one creator per line: checkout or contract activation, never both. Preserve the resulting IDs. Validate quantities and negotiated amounts explicitly; the current insert uses the line's unit price. |
| [Customer Subscriptions](../app/subscriptions/components/CreateSubscriptionDialog.tsx) | Reuse the lead, plan, amount, currency, start, next billing, due date and end date. These are customer agreements, not Makinari workspace licenses at `/billing`. Use the existing financial authorization boundary, not a browser form submitted by a signer. |
| [Period invoice generation](../app/subscriptions/generate-period-invoice.ts) | Reuse the site's subscription and canonical period identity shared with Workflows. The current action requires an active subscription, creates a pending sale and neither charges nor advances the billing schedule. It is not a pending-plan checkout API. |
| [Billing periods](../app/subscriptions/billing-period.ts) and [financial due dates](FINANCIAL_DUE_DATES.md) | Start with monthly cycles. Preserve net payment terms. Verify automated renewal, advancement and end-of-term enforcement with the worker. Storing an end date alone is not cancellation. Do not expose unsupported frequencies. |
| [Invoice checkout](../app/api/stripe/checkout/sale/route.ts) | Charge the server-owned outstanding balance. For deposits or milestones, issue the appropriate obligation and account for it against the total. Never send a client-selected fraction of a full invoice to checkout. |
| [Settlement](../app/api/stripe/webhook/sale-settlement-effects.ts) and [benefits](../app/commerce/entitlements.ts) | Activate only the exact subscriptions funded by the settled order. Customer plus product is insufficient when two contracts share a plan. Grant benefits only to an authorized buyer when the service conditions are met. |
| [Accounts Receivable](LEAD_INVOICE_PAYMENTS.md) and [Accounting](ACCOUNTING.md) | Read invoice balances, payments and refunds from their owners. Recording money already received is not a request to charge the customer. Do not post a second journal from Contracts. |

### Activation and recovery

1. At review, authorize the proposed commercial actions separately from permission to edit a document. On completion, persist the final signature and durable activation intent together. A public signer cannot supply financial authority, scope, amounts or destinations.
2. For each effect, record a stable identity based on site, signed version, line, action and milestone or period where applicable. Enforce uniqueness and concurrency safety in the database. Recheck current scope, signed terms and eligibility before execution. Reconcile uncertain outcomes against original references before retrying.
3. **Invoice first:** create or link the authorized active subscription, then use the existing period invoice path. **Payment first:** use an order and its pending subscription, then activate on verified settlement. Map the paid first cycle before renewals run; never create a second first-period invoice. Keep future service access gated until its start date.
4. If a dependency fails, display **Signed · Activation pending** with the failed step and authorized recovery action. Resume only unfinished work. Never ask the customer to sign again or replay fulfilled effects to repair billing.
5. Reconcile all changed or ended agreements with Subscriptions before the next period. Do not overwrite paid or already-issued invoices, cancel unrelated plans or make retroactive price changes. Route conflicts to an authorized reviewer.

### After signing

- Offer **Show payment button** (default), **Continue to checkout**, **Email payment link** or **No immediate payment**. Show the amount and currency before signing. Only the designated payer receives a payable link when the agreed trigger is satisfied and a balance exists.
- Reuse the [public payment action](../app/documents/components/PublicDocumentPaymentAction.tsx) for presentation. Issue a separate scoped payment link; never forward the signing token to checkout. If the payer signed earlier, send the link once the required countersignature arrives. Keep the signed copy available independently of payment.
- For external providers, allow only administrator-approved HTTPS destinations resolved on the server. Do not append private document data. Show **Unverified** until verified provider confirmation or authorized reconciliation. Visiting or returning from a URL is never proof of payment.
- **Recurring invoices are not automatic card charges.** A recurring debit requires separate customer authorization and a supported payment-provider setup. Abandoned checkout leaves the agreement signed and the unpaid balance recoverable. A retry must not collect a settled balance.

## 6. Lifecycle, reporting and automation

Keep these dimensions independent. For example, an agreement may be **Signed · Scheduled · Payment pending · Upcoming**.

| Dimension | States or interpretation |
| --- | --- |
| Signing | Draft, In review, Sent, Viewed, Partially signed, Signed, Declined, Expired, Voided. Track each recipient separately. |
| Commercial activation | Not required, Scheduled, Pending, Applied, Needs review. Derive from individual actions. |
| Payment | Not required, Pending, Processing, Partially paid, Paid, Failed, Overdue, Refunded, Unverified. Show scope: deposit, invoice or period. A paid deposit is not a fully paid contract. |
| Agreement term | Upcoming, Active, Expiring soon, Ended, Terminated, Renewed. Payment status alone does not determine legal effect. |

**Renewal:** prepare a linked draft before expiry, compare terms and obtain any required approvals and signatures. Keep the exact existing subscription where appropriate. **Amendment:** identify the affected lines, effective period and difference, such as adding SEO from April. Preserve the original agreement and evidence. **Termination:** record authority and effective date, stop eligible future billing and review access separately from outstanding debt.

Billing shows issued invoices and payments separately from projected periods. Report fixed-term contract value, contracted monthly recurring revenue, invoiced, collected, outstanding and unbilled amounts per currency. Never treat a forecast as an invoice or contracted value as recognized revenue. Include signature conversion, time to completion, renewal dates and expiring recurring revenue.

Publish proposed events such as `contract.sent`, `contract.recipient_signed`, `contract.completed`, `contract.declined`, `contract.expired`, `contract.voided`, `contract.activation_applied` and `contract.renewal_due`. Derive payment notifications from confirmed financial events. Deduplicate deliveries. Site workflows may create onboarding tasks or mark a deal won on signature or payment, never both by accident. Home should show only the authenticated customer's authorized documents, not workspace notes.

## 7. Proposed persistence and access boundaries

### Existing tables

Reference the existing records by ID within the verified site. Freeze only what the parties reviewed. Later changes to a source must not rewrite a signed version, and a link does not grant access to the source.

| Existing tables | Relationship to Contracts | Owner and write boundary |
| --- | --- | --- |
| `sites`, `settings`, `locations` | Site, approved branding, defaults and applicable branch scope. | Reuse [site branding](../app/documents/site-branding.ts) and location checks. New signing policies need explicit settings validation. |
| `leads`, `companies`, `deals` | Link the customer, organization and source opportunity. Snapshot the reviewed legal names and recipient roles per version. | [CRM](../app/deals/actions.ts) owns identities and stages. Do not create a lead per signer or mark a deal won on draft creation. |
| `quotations`, `quotation_items` | Link the sales quote and each imported line by ID, preserving quantity, unit price, discounts, tax and currency. | [Quotations](../app/quotations/actions.ts) owns the original. Reuse its [conversion result](../app/quotations/quote-checkout.ts) rather than inserting another order. |
| `catalog_items` | Reference the exact item or variant, not just its `parent_id`. Validate `is_recurring` and freeze the agreed schedule. | [Catalog](../app/catalog/actions.ts) owns the product. A negotiated line never changes the catalog price. |
| `sale_orders`, `sale_order_items` | Link each activated line to the exact order and order item. | Reuse [Checkout](../app/commerce/checkout-finalize.ts) and [settlement](../app/api/stripe/webhook/sale-settlement-effects.ts). Do not infer the funded subscription from customer and product alone. |
| `sales`, `subscriptions` | Keep the returned sale and subscription IDs. Use `sales.subscription_id` and the billing period for recurring invoices. | Read `sales.amount_due` and `sales.payments` as in [Subscriptions](../app/subscriptions/actions.ts). Never maintain a second balance or payment history. |

### Proposed contract records

These are logical responsibilities, not an applied migration. Keep commercial evidence separate from HR pay contracts, Visit attestations and ordinary document sharing tokens.

| Proposed records | Responsibility |
| --- | --- |
| `contracts`, `contract_versions`, `contract_documents` | Site-owned identity, relationships, draft revision, immutable sent versions, private originals, annexes, final copies and certificates. |
| `contract_recipients`, `contract_fields`, `contract_signatures`, `contract_events` | Version-specific participant roles, field assignments, consent, evidence and append-only event history. |
| `contract_templates`, `contract_clauses`, `catalog_contract_rules` | Reusable site content, approvals and product signing requirements. |
| `contract_items`, `contract_activations`, `contract_milestones` | Agreed line snapshots, links to existing commercial records, execution receipts and non-periodic triggers only. No parallel recurring calendar or payment history. |

Apply the [security guide](SECURITY.md) and [migration policy](DATABASE_MIGRATIONS.md):

- Enforce site, actor, location, assigned-record visibility and operation permissions on every route, action, storage read and worker. Use user-scoped RLS by default. Separate read, draft, send, void, financial activation and settings permissions. A blocked screen or inaccessible linked record must not leak through search, context or exports.
- Extend the [public token lifecycle](../app/documents/public-token.ts) with recipient, version and action scope, expiry, revocation, verification limits and replay protection. Return minimal public data. Keep tokens out of logs, analytics, referrers and external destinations. Revoke obsolete invitations on revision, decline or void.
- Validate file type, size, page limits and supported PDF features before processing. Reject unreadable or unsupported files clearly. Store private documents and signature images outside public branding assets. Restrict evidence downloads and avoid retaining unnecessary personal data.

## 8. Delivery blocks and remaining gaps

Catalog reuse brings renewals and lifecycle visibility into the core design. It does not by itself implement document intelligence, negotiation or automated collection.

| Block | Deliverable | Gate before enabling |
| --- | --- | --- |
| A. Collection | Shared table and board, detail, CRM links, templates, permissions, history and read-only demo. | Separate from HR; cross-site, restricted-member and demo isolation checks pass. |
| B. Documents | Native and AI drafts, PDF upload, stable rendering, fields, variables and previews. | Final rendering matches the reviewed version on mobile and desktop. |
| C. Signing | Approvals, invitations, verification, ordering, reminders, consent, evidence and final copies. | Concurrent signing, stale links and revision tests pass; legal and retention review complete. |
| D. Commercial activation | Catalog lines, quotation reuse, one-time and monthly billing, optional links and settlement. | Exact subscription binding, first-cycle reconciliation, retries and worker end dates verified. Gate mixed collection and installments separately. |
| E. Lifecycle | Renewals, amendments, obligations, reporting, Home, Ask and product requirements across channels. | Verify each integration independently, including server-side enforcement and external worker registration. |

**Remaining document and workflow work:** PDF text extraction and automatic field detection, negotiation threads, WhatsApp delivery, arbitrary milestone triggers and expanded Instant/Assistant actions. Validate actual provider and orchestration support before advertising these actions. HR and Procurement can later reuse the signing engine without sharing underlying business permissions.

**Decisions before rollout:** choose supported jurisdictions and verification levels, retention periods, who may approve price overrides, how to allocate one payment across multiple invoices, and the policy for late signatures or partial final periods. Until an unsupported configuration is resolved, block commercial activation with an actionable explanation rather than guessing.

## 9. Acceptance scenarios for implementation

- [ ] Filter and page the shared table, open a detail and return to the same rows. Switch to the board without changing signing state. Follow exact source links; no duplicate CRM, quote or billing records appear.
- [ ] In Instant/Assistant, resolve an ambiguous quote, preview a draft and request sending. Verify no write before review, reject a stale revision or revoked access, and confirm HR-only access grants no commercial tools.
- [ ] Run all three demo walkthroughs, switch sites mid-preview and request a missing fixture. Verify no stale rows, live data requests, assistant turns, signatures, messages or payments. Direct live actions must also be denied.
- [ ] Upload an NDA, assign two sequential signers and complete it on mobile. No financial record or payment prompt appears. Only authorized recipients receive the final copy.
- [ ] Create an AI draft from a quotation. Block sending with a missing required variable. Changing the Catalog price after sending does not change the reviewed PDF or invoiced terms.
- [ ] Revise a partially signed version. Old links stop working, old evidence remains accessible to authorized reviewers and the replacement requires fresh signatures.
- [ ] Complete the six-month example with the payer signing first. Only the payer receives the link. Confirm MXN 38,000 initially, five subsequent MXN 28,000 periods and no seventh invoice.
- [ ] Retry concurrent completion, checkout, settlement and renewal events. A second agreement for the same customer and plan stays untouched. No duplicate sale, subscription, access grant or first invoice occurs.
- [ ] Abandon a deposit checkout and resume it without re-signing. Confirm only MXN 20,000 now and MXN 30,000 later. An external redirect alone never marks an invoice paid.
- [ ] Simulate an unavailable billing dependency after signing. Recover the missing effect without repeating prior actions. A renewal updates only the agreed future period.
- [ ] Verify blocked members, unrelated buyers, wrong-site products, expired links and unauthorized financial actions are denied. Test signature requirements from the direct checkout path as well as the UI.

Validate the future implementation with focused Jest tests, disposable browser journeys, payment-provider test mode and worker integration evidence. Documentation review alone does not establish these outcomes.