import { readFileSync } from 'node:fs'
import path from 'node:path'
import { installBillingLocationPredicate } from './billing-location-prerequisite'
import { installStartupTrial } from './startup-trial-postgres'

const migrations = path.resolve(__dirname, '../../supabase/migrations')
const read = (file: string) => readFileSync(path.resolve(migrations, file), 'utf8')
export const forwardMigration = '20261216023000_billing_usage_license_lock.sql'

// Synthetic rows/roles, real financial and license functions, triggers and FKs.
// In particular, register the generation BEFORE deduct_credits, as in the
// canonical bootstrap (openrouter_generation_charges_site_id_fkey).
export function installUsageLicensing(pg: { db(sql: string): string }) {
  pg.db('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;')
  installStartupTrial(pg)
  installBillingLocationPredicate(pg)
  pg.db(`CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT current_setting('request.jwt.claims',true)::jsonb; $$;`)
  for (const file of [
    '20261020002000_manual_agent_channel_activation.sql',
    '20261020003000_startup_trial_payment_history.sql',
    '20261021001000_reconcile_paid_coverage_licenses.sql',
    '../../../API/supabase/migrations/20261118230000_withdrawable_credit_consumption.sql',
    '20261125200000_stripe_late_renewal_access.sql',
    '20261125213000_individual_late_payment_access_month.sql',
    '20261125220000_automatic_late_payment_access_month.sql',
    '20261126210000_opt_in_late_payment_workspace_license.sql',
    '20261126211000_project_temporary_workspace_license.sql',
    '20261126220000_emergency_workspace_license.sql',
  ]) pg.db(read(file))
}
