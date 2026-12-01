import { readFileSync } from 'node:fs'
import path from 'node:path'
import { licenseIds as ids, licensePostgres } from './site-license-postgres'

export const migration = (name: string) => readFileSync(path.join(__dirname, '../../supabase/migrations', name + '.sql'), 'utf8')

export function installTransfer(pg: ReturnType<typeof licensePostgres>) {
  pg.db('DROP SCHEMA IF EXISTS site_transfer_private CASCADE')
  pg.install()
  pg.db(migration('20261007223500_manual_member_deactivation'))
  // Legacy objects predate the checked-in migration history. Exercise the
  // deployed ownership mirror (one row/site) and real license/write triggers.
  pg.db(`CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, last_sign_in_at timestamptz DEFAULT now(),
    deleted_at timestamptz, banned_until timestamptz, is_anonymous boolean NOT NULL DEFAULT false);
    INSERT INTO auth.users(id,email) VALUES ('${ids.owner}','${ids.owner}@example.test');
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT auth.jwt()->>'role' $$;
    ALTER TABLE site_members ALTER email SET NOT NULL;
    CREATE FUNCTION public.sync_site_ownership() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN DELETE FROM public.site_ownership WHERE site_id=OLD.id; RETURN OLD; END IF;
      INSERT INTO public.site_ownership(site_id,user_id) VALUES (NEW.id,NEW.user_id)
        ON CONFLICT (site_id) DO UPDATE SET user_id=excluded.user_id;
      RETURN NEW;
    END $$;
    CREATE TRIGGER sync_ownership_on_site_change AFTER INSERT OR DELETE OR UPDATE OF user_id ON public.sites
      FOR EACH ROW EXECUTE FUNCTION public.sync_site_ownership();
    INSERT INTO site_ownership(site_id,user_id) SELECT id,user_id FROM sites;
    -- This fixture has ordinary plan seats, no trial or late-payment grants.
    CREATE FUNCTION public.effective_site_plan(s uuid) RETURNS text LANGUAGE sql STABLE AS $$
      SELECT plan FROM public.billing WHERE site_id=s $$;`)
  const effective = migration('20261019220003_startup_trial_licensing')
  pg.db(effective.slice(effective.indexOf('CREATE FUNCTION public.site_member_has_effective_license('),
    effective.indexOf('CREATE OR REPLACE FUNCTION public.get_site_member_license(')))
  pg.db('CREATE FUNCTION public.site_member_has_access_seat(m uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT public.site_member_has_effective_license(m) $$;')
  pg.db(migration('20261201010000_transfer_site_ownership'))
}
