/** @jest-environment node */
import { isolatedPostgres, migration, postgresAvailable, uuid } from "../security/isolated-postgres"

if (!postgresAvailable && process.env.REQUIRE_REAL_POSTGRES === "1") throw new Error("Local PostgreSQL is required")
;(postgresAvailable ? describe : describe.skip)("service diagram saves use the verified actor's RLS in the write transaction", () => {
  const pg = isolatedPostgres(), author = uuid(1), reader = uuid(2), document = uuid(3), site = uuid(4)
  const call = (user: string, role = "service_role", revision = 0) => `SET ROLE ${role};
    SELECT * FROM public.save_my_record_diagram('${user}','${document}',${revision},'{}','[]','[]');`

  beforeAll(() => {
    pg.start()
    pg.db(`CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated,service_role;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT (auth.jwt()->>'sub')::uuid$$;
      CREATE FUNCTION public.current_user_has_location_restrictions() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
      CREATE TABLE public.records(id uuid PRIMARY KEY, site_id uuid NOT NULL, created_by_user_id uuid, relations jsonb, deleted_at timestamptz);
      INSERT INTO records VALUES ('${document}','${site}','${author}','{}',null);
      ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;
      CREATE POLICY visible ON public.records FOR SELECT TO authenticated USING(deleted_at IS NULL);
      CREATE POLICY editable ON public.records FOR UPDATE TO authenticated USING(created_by_user_id=auth.uid());
      GRANT SELECT,UPDATE(relations) ON public.records TO authenticated;
      CREATE FUNCTION public.user_can(uuid,text) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$;
      CREATE FUNCTION public.record_row_access(uuid,uuid,jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT $2=auth.uid()$$;
      CREATE TABLE public.saved(revision bigint, claims jsonb); GRANT INSERT,SELECT ON public.saved TO service_role;
      CREATE FUNCTION public.save_record_diagram(uuid,bigint,jsonb,jsonb,jsonb) RETURNS TABLE(revision bigint,changed_node_ids uuid[])
        LANGUAGE sql AS $$INSERT INTO public.saved VALUES ($2+1,auth.jwt()) RETURNING saved.revision,'{}'::uuid[]$$;
      REVOKE ALL ON FUNCTION public.save_record_diagram(uuid,bigint,jsonb,jsonb,jsonb) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.save_record_diagram(uuid,bigint,jsonb,jsonb,jsonb) TO service_role;`)
    pg.db(migration("20261217034500_record_edit_hint.sql"))
    pg.db(migration("20261217035000_record_diagram_actor_write.sql"))
  }, 30_000)
  afterAll(() => pg.stop())
  beforeEach(() => pg.db("TRUNCATE saved"))

  it("checks the editor and restores original claims for the service writer", () => {
    expect(pg.db(`SET request.jwt.claims='{"role":"service_role"}'; ${call(author)}`)).toBe("1|{}")
    expect(pg.db("SELECT claims::text FROM saved")).toBe('{"role": "service_role"}')
  })

  it("does not let SELECT plus a site capability authorize the write", () => {
    expect(pg.call(`SELECT record_can_edit(r) FROM records r`, reader)).toBe("f")
    expect(() => pg.db(call(reader))).toThrow(/access denied/)
    expect(pg.db("SELECT count(*) FROM saved")).toBe("0")
  })

  it("checks real write policies as well as the edit hint", () => {
    pg.db("CREATE POLICY extra_write_guard ON records AS RESTRICTIVE FOR UPDATE TO authenticated USING(false)")
    try {
      expect(pg.call("SELECT record_can_edit(r) FROM records r", author)).toBe("t")
      expect(() => pg.db(call(author))).toThrow(/access denied/)
    } finally { pg.db("DROP POLICY extra_write_guard ON records") }
    expect(pg.db("SELECT count(*) FROM saved")).toBe("0")
  })

  it.each(["authenticated", "anon"])("does not expose the service bridge to %s", role => {
    expect(() => pg.db(call(author, role))).toThrow(/permission denied/)
    expect(() => pg.db(`SET ROLE ${role}; SELECT record_diagram_private.lock_for_actor('${author}','${document}')`)).toThrow(/permission denied/)
  })
})