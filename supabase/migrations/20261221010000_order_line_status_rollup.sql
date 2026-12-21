BEGIN;
SET LOCAL lock_timeout = '5s';

-- PostgreSQL has jsonb_object_keys, not jsonb_object_length. Repair only the
-- batch count expression, preserving the location ACL wrapper and all grants.
DO $$
DECLARE
  rpc regprocedure := 'public.mutate_sale_order_item_units(uuid,uuid[],text,uuid,text)'::regprocedure;
  body text := pg_get_functiondef(rpc);
  old_count constant text := 'jsonb_object_length(transitions) <> requested_count';
  new_count constant text := '(SELECT count(*) FROM pg_catalog.jsonb_object_keys(transitions)) <> requested_count';
BEGIN
  IF body LIKE '%location_acl_assert_unscoped_rpc()%' THEN
    rpc := format('location_acl_private.original_%s(uuid,uuid[],text,uuid,text)', rpc::oid)::regprocedure;
    body := pg_get_functiondef(rpc);
  END IF;
  IF position(old_count IN body) > 0 THEN
    EXECUTE replace(body, old_count, new_count);
  ELSIF position(new_count IN body) = 0 THEN
    RAISE EXCEPTION 'Unexpected order-line batch mutation definition';
  END IF;
END;
$$;

-- A derived order status is a summary, not an instruction to start every
-- other unit. Keep the existing downward sync for explicit order changes.
DROP TRIGGER sync_order_lines_from_order_status_after_update ON public.sale_orders;
CREATE TRIGGER sync_order_lines_from_order_status_after_update
AFTER UPDATE OF status ON public.sale_orders FOR EACH ROW
WHEN (pg_trigger_depth() = 0 OR NEW.id::text IS DISTINCT FROM
      current_setting('app.order_line_rollup_id', true))
EXECUTE FUNCTION public.sync_order_lines_from_order_status();

CREATE OR REPLACE FUNCTION public.sync_order_status_from_units()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  parent record;
  next_status text;
  previous_id text := current_setting('app.order_line_rollup_id', true);
BEGIN
  -- Ignore the item-to-unit echo and order-driven rewrites. Only direct
  -- operational unit updates (single or batch) initiate a rollup.
  IF pg_trigger_depth() > 1 THEN RETURN NULL; END IF;

  FOR parent IN
    SELECT o.id, o.site_id, o.status FROM public.sale_orders o
    JOIN (
      SELECT DISTINCT i.site_id, i.sale_order_id
      FROM changed_units u JOIN prior_units p ON p.id = u.id
      JOIN public.sale_order_items i ON i.id = u.sale_order_item_id AND i.site_id = u.site_id
      WHERE i.parent_sale_order_item_id IS NULL AND u.status IS DISTINCT FROM p.status
        AND u.status IN ('preparing','in_progress','completed','ready')
    ) affected ON affected.site_id = o.site_id AND affected.sale_order_id = o.id
    WHERE o.status IN ('draft','pending','in_progress')
      AND o.marketplace_integration_id IS NULL AND o.metadata->'marketplace' IS NULL
    ORDER BY o.id FOR UPDATE OF o
  LOOP
    -- Read all units after locking the parent, not just the changed, visible
    -- or assigned subset. Modifiers are not independently actionable lines.
    SELECT CASE WHEN bool_and(u.status IN ('completed','ready'))
      THEN 'completed' ELSE 'in_progress' END INTO next_status
    FROM public.sale_order_items i
    JOIN public.sale_order_item_units u ON u.sale_order_item_id = i.id AND u.site_id = i.site_id
    WHERE i.site_id = parent.site_id AND i.sale_order_id = parent.id
      AND i.parent_sale_order_item_id IS NULL;

    IF parent.status IS DISTINCT FROM next_status THEN
      PERFORM set_config('app.order_line_rollup_id', parent.id::text, true);
      UPDATE public.sale_orders SET status = next_status, updated_at = clock_timestamp()
      WHERE site_id = parent.site_id AND id = parent.id AND status = parent.status;
      PERFORM set_config('app.order_line_rollup_id', coalesce(previous_id, ''), true);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_order_status_from_units() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS sync_order_status_after_unit_update ON public.sale_order_item_units;
CREATE TRIGGER sync_order_status_after_unit_update
AFTER UPDATE ON public.sale_order_item_units
REFERENCING OLD TABLE AS prior_units NEW TABLE AS changed_units
FOR EACH STATEMENT EXECUTE FUNCTION public.sync_order_status_from_units();

COMMIT;