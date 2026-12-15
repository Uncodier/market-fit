/** @jest-environment node */
import { ids, installSiteFixture, isolatedPostgres, migration, postgresAvailable } from "../security/isolated-postgres"

;(postgresAvailable ? describe : describe.skip)("category Markdown migration", () => {
  const { db, call, start, stop } = isolatedPostgres()

  beforeAll(() => {
    start()
    installSiteFixture(db)
    db(`CREATE TABLE public.record_categories (id integer PRIMARY KEY, site_id uuid);
      INSERT INTO public.record_categories VALUES (1, '${ids.site}'), (2, '${ids.otherSite}');
      ALTER TABLE public.record_categories ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.record_categories TO authenticated;
      CREATE POLICY record_categories_select ON public.record_categories
        FOR SELECT TO authenticated USING (public.user_can(site_id, 'select'));
      CREATE POLICY record_categories_update ON public.record_categories
        FOR UPDATE TO authenticated USING (public.user_can(site_id, 'update'))
        WITH CHECK (public.user_can(site_id, 'update'));`)
    db(migration("20261207011200_record_category_markdown.sql"))
  })
  afterAll(stop)

  it("leaves existing categories unset and lets editors save and clear their category notes", () => {
    expect(db("SELECT count(*) FROM record_categories WHERE content_markdown IS NULL;")).toBe("2")
    expect(call("UPDATE record_categories SET content_markdown = '## Notes' WHERE id = 1 RETURNING content_markdown;",
      ids.collaborator)).toBe("## Notes")
    expect(call("UPDATE record_categories SET content_markdown = NULL WHERE id = 1 RETURNING content_markdown IS NULL;"))
      .toBe("t")
  })

  it("retains read-only, cross-site, and anonymous restrictions", () => {
    expect(call("UPDATE record_categories SET content_markdown = 'No' WHERE id = 1 RETURNING id;", ids.marketing)).toBe("")
    expect(call("UPDATE record_categories SET content_markdown = 'No' WHERE id = 2 RETURNING id;")).toBe("")
    expect(db("SELECT has_column_privilege('anon', 'record_categories', 'content_markdown', 'UPDATE');")).toBe("f")
  })

  it("enforces the size limit outside the application", () => {
    expect(() => call("UPDATE record_categories SET content_markdown = repeat('x', 12001) WHERE id = 1;"))
      .toThrow(/record_categories_markdown_length/)
  })
})