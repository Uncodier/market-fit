import { readFileSync } from "node:fs"
import { join } from "node:path"
import { id, migrations } from "./trash-database-fixture"

const migration = (name: string) => readFileSync(join(process.cwd(), "supabase/migrations", name + ".sql"), "utf8")
const diagrams = migration("20260916020500_record_diagrams")
const retrieval = migration("20260916020600_record_diagram_retrieval")
const access = migration("20260916020700_records_access_hardening")

// Upgrade the small soft-trash fixture to the real FK graph. Use the original
// diagram table definitions; vector search/indexing is not needed for these tests.
export function installBulkFixture(db: (sql: string) => string, lifecycle: "private" | "original" = "private") {
  db(`DROP SCHEMA IF EXISTS records_lock_private CASCADE;
    DROP TABLE record_embedding_jobs, record_diagram_edges, record_diagram_nodes, record_diagrams CASCADE;
    CREATE TABLE sites(id uuid PRIMARY KEY, user_id uuid);
    INSERT INTO sites VALUES ('${id(10)}','${id(1)}'),('${id(11)}','${id(5)}');
    CREATE TABLE site_ownership(site_id uuid,user_id uuid);
    CREATE TABLE site_members(site_id uuid,user_id uuid,status text,restrict_to_assigned_only boolean);
    INSERT INTO site_members SELECT site_id,user_id,CASE WHEN active THEN 'active' ELSE 'inactive' END,false FROM actors;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    INSERT INTO auth.users SELECT user_id FROM actors;
    ALTER TABLE record_categories DROP CONSTRAINT record_categories_parent_category_id_fkey,
      ADD FOREIGN KEY (parent_category_id) REFERENCES record_categories ON DELETE SET NULL,
      ALTER COLUMN site_id DROP NOT NULL, ADD updated_at timestamptz DEFAULT now();
    ALTER TABLE records ALTER COLUMN site_id DROP NOT NULL, ADD summary text, ADD embedding text, ADD updated_at timestamptz DEFAULT now();
    CREATE FUNCTION update_modified_column() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
    CREATE TRIGGER update_records_modtime BEFORE UPDATE ON records FOR EACH ROW EXECUTE FUNCTION update_modified_column();
    ${diagrams.slice(0, diagrams.indexOf("CREATE INDEX IF NOT EXISTS idx_record_diagram_nodes_record")).replace("vector(1536)", "text")}
    ${diagrams.slice(diagrams.indexOf("CREATE OR REPLACE FUNCTION public.save_record_diagram("))}
    ${retrieval.slice(retrieval.indexOf("CREATE OR REPLACE FUNCTION public.claim_record_embedding_jobs("),
      retrieval.indexOf("CREATE OR REPLACE FUNCTION public.save_record_diagram_node_embedding("))}
    ${access.slice(access.indexOf("ALTER TABLE public.records\n  DROP CONSTRAINT"))}
    ${migration("20260926075940_restore_ai_feedback_record_keys")}
    ${migration("20261111032000_records_relation_admission")}
    DROP FUNCTION guard_trashed_record_embedding_job(),guard_trashed_record_diagram_write(),cancel_trashed_record_embedding_jobs() CASCADE;
    ${migrations[2]}
    ${migration("20261117210000_records_creator_access")}
    ${migration("20261117223000_record_diagram_trash_guard_ambiguity")}
    ${lifecycle === "private" ? migration("20261120232000_records_lock_concurrency") : ""}
    ${migration("20261123174000_records_document_modified_at")}
    ${migration("20261124010000_records_field_value_compatibility")}
    ${migration("20261124011000_records_schema_write_fence")}
    ${migration("20261126001000_records_primary_date")}
    ${migration("20261207011200_record_category_markdown")}
    ${lifecycle === "private" ? migration("20261207231000_records_bulk_trash") : ""}`)
}