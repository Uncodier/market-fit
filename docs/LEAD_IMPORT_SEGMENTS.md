# Lead import segments

In **Leads → Import**, use the optional `Segment` column in the CSV, JSON, or
Excel (`.xlsx`) template. `segment_id` is also recognized, or use **Map Fields**
to map a custom column to **Segment (name or ID)**. Use one column and supply
the name or UUID of an existing segment on each row. Leave it empty for no
segment.

Name matching ignores case and whitespace: `Partner Accounts`,
`partner   accounts`, and `PARTNERACCOUNTS` match the same name. If more than
one existing segment matches, use its ID. Unknown and ambiguous references are
reported by data-row number before any leads are inserted. Fix the file and try
again. Imports never create or merge segments.

The import action requires a signed-in user with insert capability for the
selected site. It resolves references against that site's segments using the
user-scoped Supabase client and RLS, and stops if the directory cannot be
verified. No schema migration is needed.