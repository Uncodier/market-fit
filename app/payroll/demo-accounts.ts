// These are preview-only accounts. Never install this mapping in a real chart.
export const demoPayrollMapping = { gross: '5610', employer: '5620', wages: '2400', withholding: '2410', contribution: '2420', cash: '1000' } as const
export const demoPayrollAccounts = [
  { code: demoPayrollMapping.gross, label: 'Salaries & Benefits', type: 'expense' },
  { code: demoPayrollMapping.employer, label: 'Employer payroll contributions', type: 'expense' },
  { code: demoPayrollMapping.wages, label: 'Wages payable', type: 'liability' },
  { code: demoPayrollMapping.withholding, label: 'Payroll withholding payable', type: 'liability' },
  { code: demoPayrollMapping.contribution, label: 'Employer contributions payable', type: 'liability' },
  { code: demoPayrollMapping.cash, label: 'Cash clearing', type: 'asset' },
] as const

export const demoPayrollPaymentReference = (paidOn: string) => `DEMO-WAGES-${paidOn}`