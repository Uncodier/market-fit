import { readFileSync } from "node:fs"
import { join } from "node:path"
import { installBulkFixture } from "./bulk-trash-database-fixture"
import { id, localDatabase } from "./trash-database-fixture"

const migration = (name: string) => readFileSync(join(process.cwd(), "supabase/migrations", `${name}.sql`), "utf8")
export const sharingMigration = () => migration("20261217040000_record_member_access")
export const key = (n: number) => `'${id(n)}'`
export const grantTable = "record_access_private.member_grants"
const diagrams = migration("20260916020500_record_diagrams")

// Users 1/2: primary owner (no membership row) / admin. 3: assigned-only
// recipient. 4/5/6/7: inactive / foreign / location-limited / read-only admin.
// 8/9: assigned-only creator / scalar assignee, 12: unrestricted non-manager.
// Membership IDs deliberately differ from account IDs.
export function prepareMemberAccess(pg: ReturnType<typeof localDatabase>, bulk: "none" | "bulk" | "comments" = "none") {
  pg.db(`DROP SCHEMA IF EXISTS record_access_private CASCADE;
    DROP SCHEMA IF EXISTS record_diagram_private CASCADE;
    DROP SCHEMA IF EXISTS records_presentation_private CASCADE;
    DROP ROLE IF EXISTS record_access_reader, record_diagram_actor;`)
  pg.reset()
  installBulkFixture(pg.db, bulk === "none" ? "original" : "private")
  pg.db(`ALTER TABLE sites ADD archived_at timestamptz;
    ALTER TABLE actors ADD global_location_restricted boolean NOT NULL DEFAULT false,
      ADD can_select boolean NOT NULL DEFAULT true;
    CREATE FUNCTION current_user_has_location_restrictions() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS(SELECT FROM public.actors WHERE user_id=auth.uid() AND global_location_restricted) $$;
    CREATE OR REPLACE FUNCTION user_can(s uuid, action text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS(SELECT FROM public.actors a JOIN public.sites t ON t.id=a.site_id
        WHERE a.site_id=s AND a.user_id=auth.uid() AND a.active AND t.archived_at IS NULL AND
        CASE action WHEN 'select' THEN a.can_select WHEN 'update' THEN a.can_update WHEN 'delete' THEN a.can_delete ELSE true END) $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT coalesce(nullif(current_setting('request.jwt.claims', true),'')::jsonb, '{}'::jsonb) $$;
    ALTER TABLE site_members ADD id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ADD name text,
      ADD email text DEFAULT 'fixture-only@example.invalid', ADD role text,
      ADD manually_disabled boolean DEFAULT false, ADD license_suspended boolean DEFAULT false,
      ADD blocked_screens text[] DEFAULT '{}', ADD has_seat boolean DEFAULT true;
    CREATE FUNCTION site_member_has_access_seat(m uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT has_seat FROM public.site_members WHERE id=m $$;
    INSERT INTO actors(user_id,site_id,role) VALUES
      (${key(8)},${key(10)},'collaborator'),(${key(9)},${key(10)},'collaborator'),(${key(12)},${key(10)},'collaborator');
    INSERT INTO auth.users VALUES (${key(8)}),(${key(9)}),(${key(12)});
    DELETE FROM site_members WHERE user_id=${key(1)};
    INSERT INTO site_members(site_id,user_id,status,restrict_to_assigned_only)
      SELECT site_id,user_id,'active',true FROM actors WHERE user_id IN (${key(8)},${key(9)},${key(12)});
    UPDATE site_members m SET id=('00000000-0000-4000-8000-'||lpad((100+right(m.user_id::text,2)::int)::text,12,'0'))::uuid,
      name=CASE WHEN m.user_id=${key(3)} THEN NULL ELSE 'Member '||right(m.user_id::text,2)::int END,
      role=a.role, restrict_to_assigned_only=m.user_id IN (${key(3)},${key(8)},${key(9)}) FROM actors a WHERE a.user_id=m.user_id;
    INSERT INTO site_members(id,site_id,status,role) VALUES (${key(120)},${key(10)},'pending','collaborator');
    INSERT INTO records(id,site_id,category_id,title,created_by_user_id) VALUES
      (${key(33)},${key(11)},${key(23)},'Foreign',${key(5)}),(${key(34)},${key(10)},${key(20)},'Document',${key(8)});
    SET request.jwt.claim.sub=${key(1)};
    UPDATE record_categories SET template_fields='[{"id":"assignee","name":"assignee","type":"relation","relationTarget":"team_member"}]'
      WHERE id=${key(20)};
    UPDATE records SET relations=jsonb_build_object('assignee',${key(9)}::text) WHERE id=${key(34)};
    -- Reinstall the actual child read policies and ACLs omitted by installBulkFixture (which skips vector indexes).
    DROP FUNCTION public.can_access_record_diagram(uuid,uuid,text) CASCADE;
    ${diagrams.slice(diagrams.indexOf("ALTER TABLE public.record_diagrams ENABLE ROW LEVEL SECURITY"),
      diagrams.indexOf("CREATE OR REPLACE FUNCTION public.save_record_diagram("))}
    INSERT INTO record_diagrams(record_id,site_id) VALUES (${key(34)},${key(10)}),(${key(30)},${key(10)});
    INSERT INTO record_diagram_nodes(id,record_id,site_id) VALUES
      (${key(70)},${key(34)},${key(10)}),(${key(71)},${key(34)},${key(10)}),(${key(72)},${key(30)},${key(10)});
    INSERT INTO record_diagram_edges(record_id,site_id,source_node_id,target_node_id)
      VALUES (${key(34)},${key(10)},${key(70)},${key(71)});
    INSERT INTO record_embedding_jobs(record_id,site_id,diagram_revision) VALUES (${key(34)},${key(10)},0)
      ON CONFLICT DO NOTHING;
    GRANT SELECT ON records TO service_role;`)
  if (bulk === "comments") pg.db(migration("20261217030000_record_category_presentation"))
  pg.db(migration("20261217034500_record_edit_hint"))
  pg.db(migration("20261217035000_record_diagram_actor_write"))
}