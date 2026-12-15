import type { Approved } from './contract'

// Fixed columns: no GPS, HR notes, free-text names, tokens or review reasons.
const fields = ['work_date','employee_id','location_id','approval_id','approved_by','approved_at','id','start_at','end_at',
  'time_zone','minutes','classification','start_source_id','end_source_id','start_correction_id','end_correction_id'] as const
export function approvedCsv(rows: Approved[]) {
  const quote = (cell: unknown) => {
    const text = String(cell ?? '')
    const safe = /^[\u0000-\u0020]*[=+@-]|^[\t\n\r]/.test(text) ? "'" + text : text
    return `"${safe.replaceAll('"','""')}"`
  }
  return [fields.join(','), ...rows.map(row => fields.map(f => quote(row[f])).join(','))].join('\r\n') + '\r\n'
}
