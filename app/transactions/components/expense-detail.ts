export interface ExpensePayable {
  amount: number
  amount_due: number
  currency: string
  due_date: string | null
  vendor: { name: string } | null
}

export interface ExpenseDetail {
  id: string
  site_id: string
  category: string
  amount: number
  currency: string
  created_at: string
  date: string
  type: string
  description: string | null
  accounting_state: string
  payable: ExpensePayable | null
  campaign: { title: string } | null
  lead: { name: string | null; email: string | null } | null
  location: { name: string } | null
  catalogItem: { name: string } | null
  catalogCategory: { name: string } | null
}