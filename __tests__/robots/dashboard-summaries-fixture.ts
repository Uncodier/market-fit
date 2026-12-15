import { ids, installSiteFixture, migration, uuid } from '../security/isolated-postgres'

export const robot = { own: uuid(101), private: uuid(102), other: uuid(103), archived: uuid(104) }
export const children = ['assets', 'instance_nodes', 'requirement_status', 'instance_logs'] as const
export const change = migration('20261215225900_robot_dashboard_summaries.sql')

export function installDashboardFixture(db: (sql: string) => string) {
  installSiteFixture(db)
  db(`CREATE TABLE remote_instances(id uuid PRIMARY KEY, site_id uuid NOT NULL REFERENCES sites,
        user_id uuid NOT NULL, is_archived boolean NOT NULL DEFAULT false);
      CREATE TABLE assets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL REFERENCES sites,
        instance_id uuid REFERENCES remote_instances, file_path text, file_type text, name text,
        created_at timestamptz NOT NULL DEFAULT now(), only_for uuid);
      CREATE TABLE instance_nodes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL REFERENCES sites,
        instance_id uuid NOT NULL REFERENCES remote_instances, type text NOT NULL, only_for uuid);
      CREATE TABLE requirement_status(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL REFERENCES sites,
        instance_id uuid REFERENCES remote_instances, requirement_id uuid NOT NULL, only_for uuid);
      CREATE TABLE instance_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL REFERENCES sites,
        instance_id uuid NOT NULL REFERENCES remote_instances, message text NOT NULL, created_at timestamptz NOT NULL,
        log_type text NOT NULL, details jsonb, only_for uuid);
      -- Model deployed lookup indexes, not new indexes shipped by the migration.
      CREATE INDEX assets_instance_created_id_idx ON assets(instance_id,created_at DESC,id DESC);
      CREATE INDEX assets_instance_image_created_id_idx ON assets(instance_id,created_at DESC,id DESC)
        WHERE file_type LIKE 'image/%';
      CREATE INDEX idx_instance_nodes_instance_id ON instance_nodes(instance_id);
      CREATE INDEX idx_req_status_instance_id ON requirement_status(instance_id);
      CREATE INDEX idx_instance_logs_lookup ON instance_logs(instance_id,log_type,created_at DESC);
      CREATE INDEX idx_instance_logs_instance_created_at ON instance_logs(instance_id,created_at DESC);
      GRANT SELECT ON remote_instances, assets, instance_nodes, requirement_status, instance_logs TO authenticated;
      ALTER TABLE remote_instances ENABLE ROW LEVEL SECURITY;
      INSERT INTO site_members VALUES ('${ids.otherSite}', '${ids.collaborator}', 'collaborator', 'active');
      INSERT INTO remote_instances(id,site_id,user_id,is_archived) VALUES
        ('${robot.own}', '${ids.site}', '${ids.collaborator}', false),
        ('${robot.private}', '${ids.site}', '${ids.owner}', false),
        ('${robot.other}', '${ids.otherSite}', '${ids.collaborator}', false),
        ('${robot.archived}', '${ids.site}', '${ids.collaborator}', true);`)

  // Real site membership policy from this branch plus independent fixture
  // restrictions to detect bypass of either parent or child RLS. These are not
  // intended to reimplement the production location, seat, or procurement ACLs.
  const base = migration('20260825160000_fix_site_role_and_delete_caps.sql')
  db(base.slice(base.indexOf('DROP POLICY IF EXISTS "remote_instances_access_policy"')))
  db(`CREATE POLICY assigned_parent ON remote_instances AS RESTRICTIVE FOR SELECT TO authenticated USING (
      current_user_site_role(site_id) IN ('owner','admin') OR user_id = (SELECT auth.uid()));
    ${children.map(table => `
      ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
      CREATE POLICY member ON ${table} FOR SELECT TO authenticated USING (user_can(site_id,'select'));
      CREATE POLICY private_child ON ${table} AS RESTRICTIVE FOR SELECT TO authenticated
        USING (only_for IS NULL OR only_for = (SELECT auth.uid()));`).join('\n')}`)

  // Extra rows over the PostgREST default 1000 rows. Status counts are rows,
  // not distinct requirement IDs. All wf-* types outside WF_LOAD_NODE_TYPES
  // remain ordinary nodes, including wf-result.
  const own = `'${ids.site}','${robot.own}'`
  const crossed = `'${ids.otherSite}','${robot.own}'`
  db(`INSERT INTO instance_nodes(site_id,instance_id,type) SELECT ${own},'prompt' FROM generate_series(1,1001);
    INSERT INTO instance_nodes(site_id,instance_id,type,only_for) VALUES
      (${own},'wf-trigger',NULL),(${own},'wf-step',NULL),(${own},'wf-condition',NULL),
      (${own},'wf-result',NULL),(${own},'wf-other',NULL),(${own},'wf-trigger','${ids.owner}'),
      (${crossed},'prompt',NULL);
    INSERT INTO requirement_status(site_id,instance_id,requirement_id)
      SELECT ${own},'${uuid(910)}' FROM generate_series(1,1001);
    INSERT INTO requirement_status(site_id,instance_id,requirement_id,only_for) VALUES
      (${own},'${uuid(910)}','${ids.owner}'),(${crossed},'${uuid(910)}',NULL);
    INSERT INTO assets(site_id,instance_id,file_path,file_type,created_at)
      SELECT ${own},'old.txt','text/plain','2026-01-01' FROM generate_series(1,1001);
    INSERT INTO assets(id,site_id,instance_id,file_path,file_type,name,created_at,only_for) VALUES
      ('${uuid(300)}',${own},'older.png','image/png','Older','2026-03-01',NULL),
      ('${uuid(301)}',${own},'visible.png','image/png','Avatar','2026-03-01',NULL),
      ('${uuid(302)}',${own},'not-image','Image/png','Case-sensitive','2026-03-02',NULL),
      ('${uuid(303)}',${own},'doc.pdf','application/pdf','Doc','2026-03-02',NULL),
      ('${uuid(304)}',${own},'recent.txt','text/plain','Most recent','2026-03-02',NULL),
      ('${uuid(305)}',${own},'private.png','image/jpeg','Private','2026-03-03','${ids.owner}'),
      ('${uuid(306)}',${crossed},'wrong-site.png','image/jpeg','Wrong site','2026-03-04',NULL);
    INSERT INTO instance_logs(id,site_id,instance_id,message,log_type,created_at,details,only_for) VALUES
      ('${uuid(401)}',${own},'old user','user_action','2026-03-01',NULL,NULL),
      ('${uuid(402)}',${own},'visible user','user_action','2026-03-01',
        '{"token":"secret","attachments":[{"name":"","file_name":"report.pdf","title":"ignore","url":"secret"}]}',NULL),
      ('${uuid(403)}',${own},'old agent','agent_action','2026-03-01',NULL,NULL),
      ('${uuid(404)}',${own},'visible system','system','2026-03-01',
        '{"attachments":[{"name":"first hidden"},{"name":"second hidden"}]}',NULL),
      ('${uuid(405)}',${own},'owner agent','agent_action','2026-03-02',NULL,'${ids.owner}'),
      ('${uuid(406)}',${own},'owner user','user_action','2026-03-02',NULL,'${ids.owner}'),
      ('${uuid(407)}',${crossed},'wrong site agent','system','2026-03-03',NULL,NULL),
      ('${uuid(408)}',${crossed},'wrong site user','user_action','2026-03-03',NULL,NULL),
      ('${uuid(409)}',${own},'ignore tool log','tool_call','2026-03-04',NULL,NULL);
    -- These child rows are independently readable by the collaborator, even
    -- though their parent is not. They cannot establish parent visibility.
    INSERT INTO assets(site_id,instance_id,file_path,file_type) VALUES
      ('${ids.site}','${robot.private}','hidden-parent.png','image/png'),
      ('${ids.otherSite}','${robot.other}','other.png','image/png');
    ANALYZE;`)
  // Simulate Supabase default grants; the new function must revoke them.
  db('ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;')
  db(change)
}