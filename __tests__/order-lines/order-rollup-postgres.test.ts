/** @jest-environment node */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { disposablePostgres, postgresAvailable, uuid } from "../inventory/movements-postgres"

const sql = (name: string) => readFileSync(join(process.cwd(), "supabase/migrations", name), "utf8")
const rollup = sql("20261221010000_order_line_status_rollup.sql")
const site = uuid(1), order = uuid(2), item = uuid(3), second = uuid(4)
const suite = postgresAvailable ? describe : describe.skip

suite("order status from operational units in disposable PostgreSQL", () => {
  const pg = disposablePostgres()
  const { db } = pg
  const status = () => db(`SELECT status FROM sale_orders WHERE id='${order}'`)
  const units = () => db(`SELECT string_agg(status,',' ORDER BY sale_order_item_id,unit_index) FROM sale_order_item_units`)
  const change = (index: number, target: string, id = item) => db(`SELECT mutate_sale_order_item_units(
    '${site}', ARRAY(SELECT id FROM sale_order_item_units WHERE sale_order_item_id='${id}' AND unit_index=${index}),
    'set_status', NULL, '${target}')`)
  const advance = (target: string) => db(`SELECT mutate_sale_order_item_units('${site}', array_agg(id),
    'advance', NULL, jsonb_object_agg(id, '${target}'::text)::text) FROM sale_order_item_units`)

  beforeAll(() => {
    pg.start()
    db(`CREATE SCHEMA auth;
      CREATE SCHEMA location_acl_private;
      CREATE FUNCTION public.current_user_has_location_restrictions() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
      CREATE FUNCTION public.user_can(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE TABLE sites(id uuid PRIMARY KEY, user_id uuid);
      CREATE TABLE profiles(id uuid PRIMARY KEY);
      CREATE TABLE site_ownership(site_id uuid, user_id uuid);
      CREATE TABLE site_members(site_id uuid, user_id uuid, status text, role text, restrict_to_assigned_only boolean);
      CREATE TABLE shipments(id uuid PRIMARY KEY, status text, delivered_at timestamptz);
      CREATE TABLE sales(id uuid PRIMARY KEY, site_id uuid, status text, amount_due numeric);
      CREATE TABLE sale_orders(id uuid PRIMARY KEY, site_id uuid, status text, updated_at timestamptz,
        items jsonb, metadata jsonb, marketplace_integration_id uuid, sale_id uuid, origin_location_id uuid);
      CREATE TABLE sale_order_items(id uuid PRIMARY KEY, site_id uuid, sale_order_id uuid, quantity numeric,
        status text, parent_sale_order_item_id uuid, created_at timestamptz DEFAULT now(), sent_at timestamptz,
        shipment_id uuid, metadata jsonb);
      INSERT INTO sites(id) VALUES ('${site}');`)
    for (const name of [
      "20260921143000_create_sale_order_item_units.sql",
      "20260921151500_secure_order_line_unit_mutations.sql",
      "20260921151600_add_order_line_unit_milestones.sql",
      "20260921153000_harden_order_line_workflow.sql",
      "20261020030003_location_enforcement_rpc_boundary.sql",
      "20261022220000_self_service_payment_guards.sql",
    ]) db(sql(name))
    db(rollup)
  })
  afterAll(() => pg.stop())
  beforeEach(() => {
    db(`TRUNCATE sale_order_items, sale_orders, sale_order_item_units;
      INSERT INTO sale_orders(id, site_id, status) VALUES ('${order}','${site}','pending');
      INSERT INTO sale_order_items(id,site_id,sale_order_id,quantity,status,parent_sale_order_item_id)
      VALUES ('${item}','${site}','${order}',2,'new',NULL), ('${second}','${site}','${order}',1,'pending',NULL),
        ('${uuid(5)}','${site}','${order}',1,'pending','${item}');`)
  })

  it("starts on the first unit without starting siblings and waits for the final unit across items", () => {
    change(1, "preparing")
    expect(status()).toBe("in_progress")
    expect(units()).toBe("preparing,new,pending")
    change(1, "completed")
    change(1, "preparing", second)
    change(1, "completed", second)
    expect(status()).toBe("in_progress")
    change(2, "preparing")
    change(2, "completed")
    expect(status()).toBe("completed")
    expect(units()).toBe("completed,completed,completed")
    change(1, "returned")
    expect(status()).toBe("completed")
  })

  it("preserves the location guard on the public mutation entry point", () => {
    expect(() => db(`SET ROLE authenticated; SELECT public.mutate_sale_order_item_units(
      '${site}', ARRAY[]::uuid[], 'advance', NULL, '{}')`)).toThrow(/no authorized location projection/)
    expect(status()).toBe("pending")
  })

  it("rolls up a batch atomically and rejects stale transitions", () => {
    expect(advance("preparing")).toBe("3")
    expect(status()).toBe("in_progress")
    expect(() => advance("preparing")).toThrow(/changed before/)
    expect(advance("completed")).toBe("3")
    expect(status()).toBe("completed")
  })

  it("keeps explicit downward sync and treats ready as completed without rewriting aliases", () => {
    db(`UPDATE sale_orders SET status='in_progress'`)
    expect(units()).toBe("preparing,preparing,preparing")
    db(`UPDATE sale_order_item_units SET status='ready' WHERE unit_index=2`)
    expect(status()).toBe("in_progress")
    db(`UPDATE sale_order_item_units SET status='completed' WHERE unit_index=1`)
    expect(status()).toBe("completed")
    expect(units()).toBe("completed,ready,completed")
    db(`UPDATE sale_orders SET status='cancelled'; UPDATE sale_order_item_units SET status='preparing'`)
    expect(status()).toBe("cancelled")
  })

  it("does not count cancelled units as completed or reopen marketplace orders", () => {
    db(`UPDATE sale_order_item_units SET status='cancelled' WHERE unit_index=2`)
    expect(status()).toBe("pending")
    db(`UPDATE sale_order_item_units SET status='completed' WHERE unit_index=1`)
    expect(status()).toBe("in_progress")
    db(`UPDATE sale_orders SET marketplace_integration_id=gen_random_uuid();
        UPDATE sale_order_item_units SET status='completed'`)
    expect(status()).toBe("in_progress")
  })
})