import { uuid } from "../security/isolated-postgres"

export const key = (n: number) => `'${uuid(n)}'`
const ownership = (op: string) => `user_can(site_id,'${op}') IS TRUE AND record_row_access(site_id,created_by_user_id,relations)`

// A synthetic catalog at the documented rollout boundary. Exercise only the
// new migration; do not replay historical SQL, even on the disposable cluster.
export function preparePreviewFixture(db: (sql: string) => string) {
  db(`CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth,public TO authenticated,anon,service_role;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
    CREATE TABLE sites(id uuid PRIMARY KEY,user_id uuid,archived_at timestamptz);
    CREATE TABLE site_ownership(site_id uuid REFERENCES sites,user_id uuid);
    CREATE TABLE site_members(id uuid PRIMARY KEY,site_id uuid REFERENCES sites,user_id uuid,name text,role text,
      status text DEFAULT 'active',manually_disabled boolean DEFAULT false,license_suspended boolean DEFAULT false,
      blocked_screens text[] DEFAULT '{}',seat boolean DEFAULT true,restrict_to_assigned_only boolean DEFAULT true,
      effective boolean DEFAULT true);
    CREATE TABLE site_member_location_restrictions(site_id uuid NOT NULL, site_member_id uuid NOT NULL REFERENCES site_members(id) ON DELETE CASCADE,
      location_id uuid NOT NULL, PRIMARY KEY(site_id,site_member_id,location_id));
    CREATE TABLE records(id uuid PRIMARY KEY,site_id uuid REFERENCES sites,created_by_user_id uuid,relations jsonb DEFAULT '{}',
      deleted_at timestamptz,source_type text,source_id text,title text,description text,data jsonb,UNIQUE(id,site_id));
    CREATE TABLE record_diagram_nodes(record_id uuid,site_id uuid,metadata jsonb);
    CREATE TABLE record_embedding_jobs(record_id uuid,site_id uuid);
    CREATE ROLE fixture_legacy_actor NOLOGIN NOBYPASSRLS; GRANT authenticated TO fixture_legacy_actor;
    CREATE FUNCTION current_user_site_role(s uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
      SELECT CASE WHEN t.user_id=auth.uid() THEN 'owner' ELSE (SELECT role FROM site_members m WHERE m.site_id=t.id
        AND m.user_id=auth.uid() AND m.status='active' AND m.seat LIMIT 1) END FROM sites t WHERE t.id=s AND t.archived_at IS NULL $$;
    CREATE FUNCTION user_can(s uuid,op text) RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
      SELECT current_user_site_role(s) IN ('owner','admin','collaborator') OR (op='select' AND current_user_site_role(s)='marketing') $$;
    CREATE FUNCTION record_row_access(s uuid,creator uuid,links jsonb) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
      SELECT current_user_site_role(s)='owner' OR EXISTS(SELECT FROM site_members m WHERE m.site_id=s AND m.user_id=auth.uid()
        AND m.status='active' AND (NOT restrict_to_assigned_only OR creator=auth.uid() OR links->>'assignee'=auth.uid()::text)) $$;
    CREATE FUNCTION current_user_has_location_restrictions() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
      SELECT EXISTS(SELECT FROM site_members m JOIN site_member_location_restrictions r ON (r.site_id,r.site_member_id)=(m.site_id,m.id)
        WHERE m.user_id=auth.uid() AND coalesce(current_user_site_role(m.site_id),'') NOT IN ('owner','admin')) $$;
    CREATE FUNCTION current_user_has_site_location_restrictions(s uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
      SELECT current_user_site_role(s) IS NULL OR (current_user_site_role(s) NOT IN ('owner','admin') AND EXISTS(SELECT FROM site_members m
        JOIN site_member_location_restrictions r ON (r.site_id,r.site_member_id)=(m.site_id,m.id) WHERE m.site_id=s AND m.user_id=auth.uid())) $$;
    CREATE FUNCTION site_member_has_access_seat(m uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$ SELECT seat FROM site_members WHERE id=m $$;
    CREATE FUNCTION site_user_has_effective_access(s uuid,u uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
      SELECT bool_and(effective AND seat) FROM site_members WHERE site_id=s AND user_id=u AND status='active' $$;
    REVOKE ALL ON FUNCTION site_member_has_access_seat(uuid), site_user_has_effective_access(uuid,uuid) FROM PUBLIC;
    ALTER TABLE records ENABLE ROW LEVEL SECURITY;
    CREATE POLICY records_active_select ON records AS RESTRICTIVE FOR SELECT USING(deleted_at IS NULL);
    ${["select", "insert", "update", "delete"].flatMap(op => [false,true].map(restrictive =>
      `CREATE POLICY records_${restrictive ? 'ownership_' : ''}${op} ON records ${restrictive ? 'AS RESTRICTIVE' : ''}
        FOR ${op} TO authenticated ${op !== 'insert' ? `USING (${ownership(op)})` : ''}
        ${['update','insert'].includes(op) ? `WITH CHECK (${ownership(op)})` : ''};`)).join("\n")}
    CREATE FUNCTION record_can_edit(r records) RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
      SELECT user_can(r.site_id,'update') AND record_row_access(r.site_id,r.created_by_user_id,r.relations) $$;
    ALTER TABLE record_diagram_nodes ENABLE ROW LEVEL SECURITY;
    CREATE POLICY node_read ON record_diagram_nodes FOR SELECT TO authenticated USING(EXISTS(SELECT FROM records r
      WHERE r.id=record_diagram_nodes.record_id AND r.site_id=record_diagram_nodes.site_id));
    ALTER TABLE record_embedding_jobs ENABLE ROW LEVEL SECURITY;
    CREATE POLICY job_read ON record_embedding_jobs FOR SELECT TO authenticated USING(EXISTS(SELECT FROM records r
      WHERE r.id=record_embedding_jobs.record_id AND r.site_id=record_embedding_jobs.site_id));
    GRANT SELECT ON records,record_diagram_nodes,record_embedding_jobs TO authenticated; GRANT UPDATE(title) ON records TO authenticated;
    -- Only the ACLs of these preinstalled entry points are migration prerequisites.
    ${["save_record_diagram(uuid,bigint,jsonb,jsonb,jsonb)","save_my_record_diagram(uuid,uuid,bigint,jsonb,jsonb,jsonb)"].map(fn =>
      `CREATE FUNCTION ${fn} RETURNS boolean LANGUAGE sql AS 'SELECT false'; REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC;
       GRANT EXECUTE ON FUNCTION ${fn} TO service_role;`).join("\n")}
    INSERT INTO sites VALUES(${key(10)},${key(1)},null),(${key(11)},${key(5)},null);
    INSERT INTO site_members(id,site_id,user_id,role,name,restrict_to_assigned_only) VALUES
      (${key(102)},${key(10)},${key(2)},'admin','Alex',false),(${key(103)},${key(10)},${key(3)},'collaborator','Riley',true),
      (${key(104)},${key(10)},${key(4)},'marketing','Sam',true),(${key(105)},${key(11)},${key(5)},'admin','Alex',false);
    INSERT INTO records(id,site_id,created_by_user_id,title,description,data) VALUES
      (${key(30)},${key(10)},${key(1)},'Native document','A short description.','{"file":"https://fixture.invalid/object/private"}'),
      (${key(31)},${key(10)},${key(1)},'Sibling',null,'{}'),(${key(32)},${key(11)},${key(5)},'Foreign',null,'{}');
    INSERT INTO record_embedding_jobs VALUES(${key(30)},${key(10)});
    INSERT INTO record_diagram_nodes VALUES(${key(30)},${key(10)},'{"attachments":[{"url":"https://fixture.invalid/node"}]}');`)
}