import Papa from 'papaparse'
import { rosterRow, type RosterRow } from './people-contract'

export const csvLimit = 64000
export function previewCsv(raw:string):RosterRow[] {
  if (raw.length>csvLimit) throw new Error('CSV exceeds 64 KB.')
  const csv = Papa.parse<string[]>(raw.replace(/^\uFEFF/,''),{ delimiter:',',skipEmptyLines:'greedy' })
  if (csv.errors.length) throw new Error('Invalid CSV quoting or delimiter.')
  const [headers,...rows] = csv.data
  if (headers?.map(s=>s.trim()).join(',')!=='display_name,email,location_id' || headers.length!==3) throw new Error('Expected columns: display_name,email,location_id.')
  if (!rows.length || rows.length>50) throw new Error('Preview 1 to 50 employees at a time.')
  const emails = new Set<string>()
  return rows.map((cols,i)=>{
    const row = rosterRow.safeParse({ name:cols[0],email:cols[1]?.trim()||null,branch:cols[2]?.trim()||null })
    if (cols.length!==3 || !row.success) throw new Error(`Data row ${i+1}: check the name, email and branch UUID.`)
    if (row.data.email && emails.has(row.data.email)) throw new Error(`Data row ${i+1}: duplicate email.`)
    if (row.data.email) emails.add(row.data.email)
    return row.data
  })
}
