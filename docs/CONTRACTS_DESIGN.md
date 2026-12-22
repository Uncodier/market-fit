# Contracts: electronic signing and commercial activation

**Status: proposed product design, 2026-12-21.** No Contracts routes, schema, workflows or deployments are delivered by this document. Links to existing code describe reuse candidates, not proof of production readiness.

**Decision:** Contracts records what the parties agreed to and authorizes specific commercial actions once the required signatures are complete. Catalog defines what is sold. Sales and Subscriptions invoice it. Checkout collects it. Contracts must not create a second billing engine, payment ledger or renewal scheduler.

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
| Detail | Overview, Document, Products, Billing, Recipients and Activity. Link to authoritative invoices, subscriptions, orders and original quotation. |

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

These are logical responsibilities, not an applied migration. Prefer existing site settings and relations where appropriate.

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
| A. Collection | Contracts, detail, CRM links, templates, permissions and history. | Separate from HR; cross-site and restricted-member checks pass. |
| B. Documents | Native and AI drafts, PDF upload, stable rendering, fields, variables and previews. | Final rendering matches the reviewed version on mobile and desktop. |
| C. Signing | Approvals, invitations, verification, ordering, reminders, consent, evidence and final copies. | Concurrent signing, stale links and revision tests pass; legal and retention review complete. |
| D. Commercial activation | Catalog lines, quotation reuse, one-time and monthly billing, optional links and settlement. | Exact subscription binding, first-cycle reconciliation, retries and worker end dates verified. Gate mixed collection and installments separately. |
| E. Lifecycle | Renewals, amendments, obligations, reporting, Home, Ask and product requirements across channels. | Verify each integration independently, including server-side enforcement and external worker registration. |

**Remaining document and workflow work:** approved clause library, PDF text extraction and field detection, version comparison, negotiation comments, internal approval routing, WhatsApp delivery, milestone triggers and agent tools. Reuse shared components where possible; validate actual provider and orchestration support before advertising these actions. HR and Procurement can later reuse the signing engine without sharing underlying business permissions.

**Decisions before rollout:** choose supported jurisdictions and verification levels, retention periods, who may approve price overrides, how to allocate one payment across multiple invoices, and the policy for late signatures or partial final periods. Until an unsupported configuration is resolved, block commercial activation with an actionable explanation rather than guessing.

## 9. Acceptance scenarios for implementation

- [ ] Upload an NDA, assign two sequential signers and complete it on mobile. No financial record or payment prompt appears. Only authorized recipients receive the final copy.
- [ ] Create an AI draft from a quotation. Block sending with a missing required variable. Changing the Catalog price after sending does not change the reviewed PDF or invoiced terms.
- [ ] Revise a partially signed version. Old links stop working, old evidence remains accessible to authorized reviewers and the replacement requires fresh signatures.
- [ ] Complete the six-month example with the payer signing first. Only the payer receives the link. Confirm MXN 38,000 initially, five subsequent MXN 28,000 periods and no seventh invoice.
- [ ] Retry concurrent completion, checkout, settlement and renewal events. A second agreement for the same customer and plan stays untouched. No duplicate sale, subscription, access grant or first invoice occurs.
- [ ] Abandon a deposit checkout and resume it without re-signing. Confirm only MXN 20,000 now and MXN 30,000 later. An external redirect alone never marks an invoice paid.
- [ ] Simulate an unavailable billing dependency after signing. Recover the missing effect without repeating prior actions. A renewal updates only the agreed future period.
- [ ] Verify blocked members, unrelated buyers, wrong-site products, expired links and unauthorized financial actions are denied. Test signature requirements from the direct checkout path as well as the UI.

Validate the future implementation with focused Jest tests, disposable browser journeys, payment-provider test mode and worker integration evidence. Documentation review alone does not establish these outcomes.