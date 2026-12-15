import { actorSql, ids, installSiteFixture, migration, uuid } from '../../security/isolated-postgres'
import { messagesPostgres, messagesPostgresAvailable as postgresAvailable } from '../../chat/messages-lock-postgres-sessions'

export { actorSql, ids, postgresAvailable, uuid }
export const site = ids.site
export const coreMigrations = [
  '20261210010000_canvas_storage.sql', '20261210010100_canvas_reads.sql',
  '20261210010200_canvas_inputs.sql', '20261210010300_canvas_commands.sql',
]
export const literal = (s: string) => `'${s.replaceAll("'", "''")}'`
export const command = (key: number, input: object, tenant = site) =>
  `SELECT public.canvas_command('${tenant}','${uuid(key)}',${literal(JSON.stringify(input))}::jsonb)`
export const operation = (key: number, tenant = site) => `SELECT public.canvas_operation('${tenant}','${uuid(key)}')`
export const snapshot = (id: string, version?: number) => `SELECT public.canvas_snapshot('${site}','${id}',${version ?? 'NULL'})`
export const history = (id: string, before?: number, limit = 20) => `SELECT public.canvas_history('${site}','${id}',${before ?? 'NULL'},${limit})`
export const create = (key: number, html = '<h1>Hello</h1>', title = 'First canvas') => command(key, { action: 'create', title, html })
export const denied = (code: string) => ({ error: { code } })
export const hidden = denied('not_found')

export function deployed(source: string, header: string) {
  const at = source.indexOf(header)
  if (at < 0) throw new Error(`Missing fixture baseline: ${header}`)
  return source.slice(at, source.indexOf('$$;', at) + 3)
}

export function canvasDatabase() {
  const pg = messagesPostgres()
  const setup = () => {
    // The shared cluster has no TCP listener or configured URL. Use a UTF8
    // template0 database even on hosts which default initdb --no-locale to SQL_ASCII.
    const db = (sql: string) => pg.db(`\\connect canvas_test\n${sql}`)
    pg.db('DROP DATABASE IF EXISTS canvas_test; CREATE DATABASE canvas_test TEMPLATE template0 ENCODING \'UTF8\'')
    installSiteFixture(db)
    db(`ALTER TABLE site_members ADD id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      ADD blocked_screens text[] NOT NULL DEFAULT '{}', ADD license_suspended boolean NOT NULL DEFAULT false,
      ADD manually_disabled boolean NOT NULL DEFAULT false, ADD restrict_to_assigned_only boolean NOT NULL DEFAULT false,
      ADD created_at timestamptz NOT NULL DEFAULT now();
      INSERT INTO site_members(site_id,user_id,role,status) VALUES ('${site}','${ids.coOwner}','collaborator','active');
      CREATE TABLE site_member_location_restrictions(site_id uuid, site_member_id uuid);
      CREATE FUNCTION effective_site_plan(uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'enterprise'::text $$;
      ALTER TABLE sites ENABLE ROW LEVEL SECURITY;
      CREATE POLICY fixture_site_select ON sites FOR SELECT TO authenticated USING
        (archived_at IS NULL AND (user_id=auth.uid() OR EXISTS (SELECT FROM site_members sm WHERE sm.site_id=sites.id AND sm.user_id=auth.uid() AND sm.status='active')));
      -- Simulate Supabase default privileges, including service_role defaults.
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon,authenticated,service_role;`)
    const licensing = migration('20261019220003_startup_trial_licensing.sql')
    db(deployed(licensing, 'CREATE FUNCTION public.site_member_has_effective_license('))
    db(deployed(licensing, 'CREATE OR REPLACE FUNCTION public.current_user_site_role('))
    db(deployed(migration('20261020030000_location_enforcement_scope.sql'), 'CREATE FUNCTION public.current_user_has_site_location_restrictions('))
    for (const file of coreMigrations) db(migration(file))
  }
  const db = (sql: string) => pg.db(`\\connect canvas_test\n${sql}`)
  const call = (sql: string, who = ids.owner, role = 'authenticated') => db(actorSql(sql, who, role))
  const rpc = (sql: string, who = ids.owner) => JSON.parse(call(sql, who))
  return {
    start: () => { pg.start(); pg.db('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS') },
    stop: pg.stop, setup, db, call, rpc, waitOn: pg.waitOn, closeClients: pg.closeClients,
    open: async () => {
      const connection = await pg.open()
      const pid = Number(await connection.execute('\\connect canvas_test\nSELECT pg_backend_pid()'))
      return { execute: connection.execute, pid }
    },
    enable: (tenant = site) => db(`INSERT INTO canvas_site_features VALUES ('${tenant}',true,true,true)
      ON CONFLICT(site_id) DO UPDATE SET editor_enabled=true, assistant_enabled=true, media_enabled=true`),
  }
}