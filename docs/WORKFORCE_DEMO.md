# Workforce demo walkthrough

Open `/demo?client=demo-ecom-es-456&lang=es&page=/payroll` in the app. The same read-only walkthrough is available for `demo-saas-en-123` (USD), `demo-ecom-es-456` (EUR), and `demo-habituall` (MXN). These are local presentation fixtures, not a seed to run against a database. No payroll posting, receipt, QR token, bank transfer or employee login is created.

1. **Organization chart and HR:** explore fictional employees in the site's own branches. Compare active and terminated employment separately from attendance enrollment.
   Open **HR → Contracts** and use the status tabs to explore active, upcoming, and ended sample terms. The fixtures are read-only and leave the two example payroll weeks unchanged.
2. **Attendance:** switch between punches, open shifts and corrections. Open the hours review and compare the two sample weeks. The closed week has five approved eight-hour weekdays per paid employee. The later draft has one unresolved clock-in; the missing interval is not paid or treated as an approved zero-hour day.
3. **Payroll:** the default draft demonstrates a blocker. Select the displayed closed sample week for the released statement and employee-level evidence. Dates follow completed Monday–Sunday weeks in UTC, even across a year boundary. The demo does not calculate arbitrary historical runs.
4. **Payroll accounting and Finance:** open `/finance?source=payroll`. Two employees at 25 per hour earn gross wages of 2,000, with 200 withheld and 100 of employer contributions. Employer cost is 2,100; net wages are 1,800. One recorded wage payment of 900 reduces cash and the wage liability, not the expense. Remaining liabilities are 900 wages, 200 withholding and 100 contributions. The blocked draft is absent from the ledger. All amounts are in the selected demo currency, without FX conversion.

The workforce tabs in Settings show the sample configuration without saving. Public personal clock and payslip routes remain real, identity-bound flows: an administrator demo is not an employee session.
