# Accounts Payable

## Consolidated view: bills and designated expenses

Accounts Payable is available at `/accounts-payable` in **Buying**, immediately
after Bills. It clones the Accounts Receivable page's responsive filter controls,
document table, supplier-level balances, currency-separated totals, and payment menu.
Supplier links open the existing `/companies/[id]` detail route.

The list groups outstanding, non-draft bills and explicitly unpaid standalone expenses by creditor company. Expand the open-item count to see each source, balance and due date; follow a source link to `/bills/[id]` or `/transactions/[id]`. The default tabs include both sources; **Cancelled purchases** shows only cancelled purchases with an
outstanding balance. This uses purchase status, not purchase order relationships.
Suppliers without a due date have their own filter, and overdue status uses the
local calendar date. Search, sorting, counts, and totals apply to the visible list.

**Record bill payment** loads the selected supplier's open bills within
the current site and active/cancelled scope. Choosing a bill opens the existing
`RegisterPurchasePaymentDialog`. Bills with unknown currency display a safe label
and cannot be selected until their currency is corrected. Payment completion emits
`purchase:payment-recorded` with the site ID; the page refreshes only its current
site's cache. Demo and read-only users cannot open the payment flow.

In **Transactions**, choose **Record as payable** only for a new, fully unpaid expense not already represented by a bill. Choose its creditor company and optionally its due date. To record a payment already made, open the expense, enter the amount and select **Record payment**. Partial payment reduces the balance; full payment removes it from the open list without deleting the source. Recording a payment does not initiate a transfer. Existing expenses cannot be converted, and payable expense details cannot be edited or deleted in this workflow.

**Deployment dependency:** review and apply `supabase/migrations/20261205010000_expense_payables.sql` before enabling the new application version. The migration adds opt-in payable fields, an open-balance index and guarded creation and settlement RPCs to the existing transaction source. Verify the target schema, transaction RLS and permissions against a staging site first. No production backfill is required.

Offline regression coverage lives in `__tests__/accounts-payable/`. Browser visual
parity and live payment verification require an authorized disposable fixture;
unit tests do not establish live environment readiness.

All three registered demo workspaces include shared fictional purchase records
from `lib/demo-data/accounts-payable.ts`. These cover overdue, current, undated,
partially paid, multi-currency and cancelled balances. Draft and settled bills
are excluded from payables. Dates are relative to the local calendar day, supplier
links use existing demo companies, and demo loading never calls the live payable
actions or writes to the database. Real workspaces use authenticated source reads under RLS. A failed source read is an error, not a zero balance.

In these previews, **Payroll balances** reads the same closed run shown in Payroll:
900 of net wages remain after the partial payment, with 200 withholding and 100
employer contributions outstanding. These are read-only payroll obligations,
not vendor bills, and are not added to supplier totals.

## Source coverage and payroll balances

Extend `/accounts-payable` to answer “who does this site still owe, how much, and for what?” across all database record types that originate a payable. Do not copy records into Bills. Before rollout, inventory the schema and posting flows: for each financial record type, document whether it originates, settles, adjusts or merely mirrors an obligation, and which source owns the balance. Require the same classification when adding a new financial record type.

| Source | What belongs in the consolidated view |
| --- | --- |
| Bills (`purchases`) | Preserve existing bill balances, including partial payments and the separate cancelled-with-balance filter. |
| Standalone expenses (`transactions`) | Only new expenses explicitly designated payable contribute their recorded outstanding balance. Existing expenses are not backfilled: a cost or an `accounting_state` of `pending` is not evidence of a debt. Do not enter a second payable expense for an existing bill. |
| Payroll | The restricted payroll section reads closed runs only. It shows outstanding net wages, withholding and employer contributions separately by run/currency, net of recorded remittances. It requires payroll owner access at the database, not merely purchasing access. No employee breakdown or combined public payroll total is sent to the supplier list. Authority due dates are unknown until an applicable calendar is available. |
| Other obligation sources | Include verified outstanding liabilities once creditor, lifecycle, settlement and permissions are mapped. A payment, journal mirror or second document for the same debt must not create another payable. Flag unmapped or ambiguous balances for reconciliation rather than guessing. |

**Not independent site payables:** purchase orders and quotes are commitments, not additional bills. Purchase payments reduce their source bill. Sales and customer receipts belong to receivables; refunds and customer advances have separate settlement rules. Campaign totals, order discounts, journal entries and lines are derived costs or accounting representations, not another creditor document. Site payout requests withdraw platform credits; they are not money the site owes a supplier. Tax control-account balances alone do not identify individual obligations, due dates or verified remittances.

Identify each obligation by site, authoritative source, record ID and obligation line. Link related records and apply each settlement, credit or reversal once. Show source, creditor, due date (or unknown), currency and remaining balance; group and total only within authorized scope and currency. Route payment actions to the source-specific authorized workflow, not always to the bill payment dialog. A consolidated read must not post an expense or move money.

**Acceptance example:** In one currency, a bill with 100 outstanding, a separate unpaid expense of 40, net wages payable of 850 and statutory liabilities of 230 total 1,220 for a reviewer authorized for all four balances. A transaction that mirrors the bill adds zero. Settling 850 of wages leaves 370, including the full 230 still owed to authorities. Replaying the settlement must not reduce the total again.