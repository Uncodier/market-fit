import type { RecordOutputDocument } from '@/app/records/[id]/record-output'
import { amount, type ContractDetail } from './model'

// Use plain metadata blocks: the Records description renderer interprets
// Markdown and would silently alter literal clauses and template variables.
export function previewOutput(row: ContractDetail): RecordOutputDocument {
  const terms = row.terms
  const metadata = [`Internal preview · revision ${row.revision} · Not signed`,row.customer,row.body]
  if (terms) {
    for (const line of terms.lines || []) {
      metadata.push(`${line.name || 'Item'} · ${line.quantity} × ${amount({ currency:terms.currency, amount:line.price })}${line.recurring ? ' · Recurring' : ''}`)
    }
    if (terms.discount) metadata.push(`Discount: ${amount({ currency:terms.currency,amount:terms.discount })}`)
    if (terms.tax) metadata.push(`Tax: ${amount({ currency:terms.currency,amount:terms.tax })}`)
    metadata.push(`${row.subscription_id ? 'Plan amount' : 'Quoted total'}: ${amount(terms)}`)
  }
  return { title:`Preview · ${row.title}`, paperSize:row.paper_size ?? 'A4', metadata, description:'', fields:[] }
}