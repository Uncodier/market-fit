BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- Only initialize once. Replaying the backfill would republish items that an
-- editor had since removed from Shop. Keep current RLS and role grants intact.
ALTER TABLE public.catalog_items ADD COLUMN is_shop_listed boolean NOT NULL DEFAULT false;
UPDATE public.catalog_items SET is_shop_listed = true WHERE is_marketplace_listed IS TRUE;

COMMENT ON COLUMN public.catalog_items.is_shop_listed IS
  'Opt in to the site Shop independently of Marketplace and POS. Variants may inherit from their parent.';

-- Keep the location ACL entry point and the underlying function's grants.
-- The location migration names the wrapped implementation after its original
-- OID, which differs per installation. Fail closed on unexpected definitions.
DO $migration$
DECLARE
  offsets regprocedure := to_regprocedure('public.shop_category_offsets(uuid)');
  eligibility regprocedure := to_regprocedure('public.catalog_search_eligible(public.catalog_items,uuid,text,jsonb)');
  wrapper text;
  implementation text;
  definition text;
BEGIN
  IF offsets IS NULL THEN RAISE EXCEPTION 'Missing Shop category offsets'; END IF;
  SELECT prosrc INTO wrapper FROM pg_proc WHERE oid = offsets;
  IF position('location_acl_assert_unscoped_rpc' IN wrapper) > 0 THEN
    implementation := substring(wrapper FROM 'location_acl_private\.(original_[0-9]+)\(');
    IF implementation IS NULL THEN RAISE EXCEPTION 'Unrecognized Shop ACL wrapper'; END IF;
    offsets := to_regprocedure(format('location_acl_private.%I(uuid)', implementation));
  END IF;
  SELECT pg_get_functiondef(oid) INTO definition FROM pg_proc
    WHERE oid = offsets AND prolang = (SELECT oid FROM pg_language WHERE lanname = 'sql');
  IF definition IS NULL OR position('ci.is_marketplace_listed = true' IN definition) = 0 THEN
    RAISE EXCEPTION 'Unrecognized Shop offsets definition';
  END IF;
  EXECUTE replace(definition, 'ci.is_marketplace_listed = true', 'ci.is_shop_listed = true');
  EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', offsets);

  -- The API owns the search RPC. Keep the wire contract: a legacy Shop caller
  -- can still send the old shared filter. The channel always sets the real gate.
  IF eligibility IS NOT NULL THEN
    SELECT pg_get_functiondef(oid) INTO definition FROM pg_proc WHERE oid = eligibility;
    IF position('i.is_marketplace_listed IS TRUE AND i.parent_id IS NULL' IN definition) = 0
        OR position('FROM jsonb_each(p_filters) f' IN definition) = 0
        OR position('p_channel IN (''shop'',''marketplace'')' IN definition) = 0 THEN
      RAISE EXCEPTION 'Unrecognized catalog search eligibility definition';
    END IF;
    definition := replace(definition, 'FROM jsonb_each(p_filters) f',
      'FROM jsonb_each(CASE WHEN p_channel = ''shop'' THEN p_filters - ''is_marketplace_listed'' ELSE p_filters END) f');
    EXECUTE replace(definition, 'i.is_marketplace_listed IS TRUE AND i.parent_id IS NULL',
      '(CASE WHEN p_channel = ''shop'' THEN i.is_shop_listed ELSE i.is_marketplace_listed END) IS TRUE AND i.parent_id IS NULL');
  END IF;
END;
$migration$;

DO $check$
BEGIN
  IF EXISTS (SELECT 1 FROM public.catalog_items WHERE is_shop_listed IS DISTINCT FROM (is_marketplace_listed IS TRUE)) THEN
    RAISE EXCEPTION 'Shop publication backfill did not preserve visibility';
  END IF;
END;
$check$;
NOTIFY pgrst, 'reload schema';
COMMIT;