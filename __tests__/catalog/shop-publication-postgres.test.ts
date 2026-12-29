/** @jest-environment node */
import { CategoryArchivePostgres, ids, migration, postgresAvailable } from "./category-archive-postgres"

const sql = migration("20261228190000_catalog_shop_publication.sql")
const offsets = migration("20260829160000_shop_category_offsets.sql")

const fixture = `
  CREATE TABLE public.catalog_categories (id uuid PRIMARY KEY, name text);
  CREATE TABLE public.catalog_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL DEFAULT '${ids.site}',
    category_id uuid, parent_id uuid, sort_order integer, name text, status text DEFAULT 'active',
    availability_mode text DEFAULT 'always', availability_status text DEFAULT 'available',
    is_marketplace_listed boolean DEFAULT true, is_pos_available boolean DEFAULT true
  );
  ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;
  CREATE POLICY members ON public.catalog_items TO authenticated USING (site_id = '${ids.site}');
  GRANT SELECT, UPDATE ON public.catalog_items TO authenticated;
  INSERT INTO public.catalog_items(name,is_marketplace_listed,is_pos_available) VALUES
    ('both',true,false),('private',false,true),('legacy',null,false);
  INSERT INTO public.catalog_items(name,status) VALUES ('archived','archived');
  INSERT INTO public.catalog_items(name,site_id) VALUES ('other','${ids.otherSite}');
  ${offsets}
  CREATE SCHEMA location_acl_private;
  ALTER FUNCTION public.shop_category_offsets(uuid) SET SCHEMA location_acl_private;
  ALTER FUNCTION location_acl_private.shop_category_offsets(uuid) RENAME TO original_1234;
  REVOKE ALL ON FUNCTION location_acl_private.original_1234(uuid) FROM anon, authenticated, service_role;
  CREATE FUNCTION public.location_acl_assert_unscoped_rpc() RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;
  CREATE FUNCTION public.shop_category_offsets(p_site_id uuid) RETURNS TABLE(name text, "offset" integer, count integer)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
    BEGIN PERFORM public.location_acl_assert_unscoped_rpc(); RETURN QUERY SELECT * FROM location_acl_private.original_1234($1); END $$;
  REVOKE ALL ON FUNCTION public.shop_category_offsets(uuid) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.shop_category_offsets(uuid) TO authenticated;
  CREATE FUNCTION public.catalog_search_eligible(i public.catalog_items, p_site_id uuid, p_channel text, p_filters jsonb)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog,pg_temp AS $$
    SELECT i.site_id = p_site_id AND NOT EXISTS (
      SELECT 1 FROM jsonb_each(p_filters) f WHERE to_jsonb(i)->f.key IS DISTINCT FROM f.value
    ) AND CASE WHEN p_channel IN ('shop','marketplace') THEN
      i.status = 'active' AND i.is_marketplace_listed IS TRUE AND i.parent_id IS NULL
      AND (i.availability_mode IS DISTINCT FROM 'manual' OR i.availability_status = 'available')
      WHEN p_channel = 'pos' THEN i.is_pos_available ELSE false END
  $$;
  REVOKE ALL ON FUNCTION public.catalog_search_eligible(public.catalog_items,uuid,text,jsonb) FROM PUBLIC;
`

;(postgresAvailable ? describe : describe.skip)("Shop publication in disposable PostgreSQL", () => {
  const pg = new CategoryArchivePostgres()
  beforeAll(() => {
    pg.startCluster()
    pg.db(fixture)
    pg.db(sql)
  }, 30000)
  afterAll(() => pg.stop())

  it("backfills all rows including archived rows and preserves existing POS and Marketplace values", () => {
    expect(pg.db(`SELECT count(*) FROM catalog_items WHERE is_shop_listed IS DISTINCT FROM (is_marketplace_listed IS TRUE)`)).toBe("0")
    expect(pg.db(`SELECT count(*) FILTER (WHERE is_shop_listed), count(*) FILTER (WHERE is_marketplace_listed IS NULL),
      count(*) FILTER (WHERE is_pos_available) FROM catalog_items`)).toBe("3|1|3")
    expect(pg.db(`INSERT INTO catalog_items(name,is_marketplace_listed) VALUES ('new',true) RETURNING is_shop_listed`)).toBe("f")
  })

  it("filters Shop offsets and search independently without replacing grants or membership boundaries", () => {
    pg.call(`UPDATE catalog_items SET is_shop_listed = true WHERE name IN ('private','legacy');
      UPDATE catalog_items SET is_shop_listed = false WHERE name IN ('both','other');`)
    expect(pg.db(`SELECT is_shop_listed FROM catalog_items WHERE name='other'`)).toBe("t")
    expect(pg.call(`SELECT count FROM shop_category_offsets('${ids.site}')`)).toBe("2")
    const results = (channel: string, filters = "{}") => pg.db(`SELECT string_agg(name, ',' ORDER BY name) FROM catalog_items i
      WHERE catalog_search_eligible(i, '${ids.site}', '${channel}', '${filters}')`)
    expect(results("shop")).toBe("legacy,private")
    expect(results("shop", '{"is_marketplace_listed":true}')).toBe("legacy,private")
    expect(results("marketplace")).toBe("both,new")
    expect(pg.db(`SELECT has_function_privilege('anon','shop_category_offsets(uuid)','EXECUTE'),
      has_function_privilege('authenticated','location_acl_private.original_1234(uuid)','EXECUTE'),
      has_function_privilege('authenticated','catalog_search_eligible(catalog_items,uuid,text,jsonb)','EXECUTE')`)).toBe("f|f|f")
    expect(() => pg.db(sql)).toThrow()
    expect(results("shop")).toBe("legacy,private")
  })
})