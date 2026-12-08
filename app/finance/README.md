# Finance report contract

- `getPnLReport(siteId, fromDate, toDate, currency?, source?)` and
  `getBalanceSheetReport(siteId, asOfDate, currency?, source?)` return an account-code
  record of `{ debit, credit }` totals. Every request authorizes accounting read
  access for the requested site before reading data.
- Omit `source` for all posted journals. Pass `'payroll'` for only the effect of
  posted payroll journals, not the company's full financial position. Source is
  taken from the journal header, not the current payroll mapping or account name.
  Do not add the payroll view to all-source totals: it is already included.
- Gross wages and employer contributions enter P&L on the last earned day of the
  weekly period. Withholding is part of gross pay, not another expense. Posted
  settlements reduce cash and the corresponding payable on their payment date;
  neither a closed payslip nor a recorded but unposted remittance moves a report.
  The balance sheet carries cumulative net income in equity; the trial balance
  retains the individual accounts. There is no separate cash-flow statement.
- Each report selects exactly one valid currency. An explicit currency overrides
  the site's settings; an omitted currency requires valid `settings.currency`.
  Unknown or missing currencies fail closed, rather than mixing currencies or
  assuming USD. No exchange-rate conversion occurs. Opening balances belong only
  to the currency stored on their journal entry.
- Accounting dates use **UTC calendar days**, independent of browser or site
  time zone. P&L dates are inclusive calendar dates implemented against
  `journal_entries.entry_date` (`TIMESTAMPTZ`) as
  `[fromDateT00:00:00Z, dayAfterToDateT00:00:00Z)`. Balance sheets include all
  entries before midnight UTC after the as-of date. P&L excludes opening entries;
  balance sheets and trial balances include them.
- Production reports use the scalar `accounting_report_snapshot` RPC. Its STABLE
  invoker function uses one statement's MVCC snapshot for currency checks,
  journal validation and SQL aggregates; changes between offset pages cannot mix
  journal versions, and the Data API row cap cannot truncate its JSON totals.
  Historical NULL/invalid currencies and invalid journals block the affected
  report with an actionable reconciliation message. No partial/zero substitute
  is returned. Only demo reads retain the in-memory adapter's paginated path.
- The UI loads read-only chart metadata and aggregates together, hides totals
  until both succeed, and rejects unclassified accounts. Site, currency, date,
  tab, and refresh changes invalidate previous requests and their results.
  Report currency always follows Company Settings (`settings.currency`), with
  no report-level selector. Missing or invalid settings block loading and direct
  the user to Company Settings; changes to those settings reload the report.
- The Filter dialog selects individual account codes or whole account types.
  Matches are combined without duplication, and selections are scoped to each
  statement and site. The display and export share the same filtered totals.
  Balance checks are not shown for filtered subsets, which may omit offsetting
  accounts. Legacy payroll deep links still work; applying the dialog switches
  back to the all-source report with the selected account filters.
- CSV exports use the selected report currency in the filename and every row,
  quote text fields, escape spreadsheet formula prefixes, and release temporary
  download URLs. Numeric amounts are unconverted journal amounts.