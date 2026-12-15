import { migration } from '../../security/isolated-postgres'
import { type canvasDatabase, deployed, ids, uuid } from './fixture'

export type CanvasPg = ReturnType<typeof canvasDatabase>
export const applyCanvas = (pg: CanvasPg, suffix: string) => pg.db(migration(`202612100${suffix}.sql`))

// Only the dependencies outside the Canvas migrations are synthetic. In particular,
// debits is a local ledger sink, not a billing service or an actual account balance.
export function installMediaBase(pg: CanvasPg) {
  pg.db(`CREATE ROLE authenticator NOINHERIT; CREATE SCHEMA storage; GRANT USAGE ON SCHEMA storage TO authenticated;
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint);
    CREATE TABLE storage.objects(id uuid DEFAULT '${uuid(743)}',bucket_id text,name text,metadata jsonb,version text,owner_id text DEFAULT '${ids.owner}',
      archived_at timestamptz,is_delete_marker boolean NOT NULL DEFAULT false);
    CREATE TABLE assets(id uuid PRIMARY KEY,site_id uuid,user_id uuid,name text,is_public boolean,file_path text,file_type text,file_size integer);
    GRANT SELECT ON assets,storage.objects TO authenticated; ALTER TABLE assets ENABLE ROW LEVEL SECURITY; ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE POLICY owner_only ON assets FOR SELECT TO authenticated USING(user_id=auth.uid());
    CREATE TABLE openrouter_customer_connections(id uuid,site_id uuid,status text,selected boolean,policy_version int,credential_version int);
    CREATE TABLE debits(amount numeric,meta jsonb); CREATE FUNCTION deduct_credits(uuid,numeric,text,text,jsonb) RETURNS jsonb LANGUAGE sql AS $$ INSERT INTO public.debits VALUES($2,$5); SELECT '{"success":true}'::jsonb $$;`)
  pg.db(deployed(migration('20261020030000_location_enforcement_scope.sql'),'CREATE FUNCTION public.current_user_has_location_restrictions()'))
  pg.db(migration('20261123233000_workspace_screen_scope.sql'))
  for (const name of ['10900_canvas_source_uploads','11000_canvas_media_storage','11100_canvas_media_bindings',
    '11200_canvas_media_reads','11300_canvas_media_worker','12000_canvas_workspace_scope']) applyCanvas(pg,name)
}

export function installMediaGuards(pg: CanvasPg) {
  for (const name of ['14000_canvas_source_object_admission','14500_canvas_verified_library','14600_canvas_media_execution_roles']) applyCanvas(pg,name)
}
