import { ids, migration, uuid, type isolatedPostgres } from '../security/isolated-postgres';
import { registerIds } from './register-postgres-fixture';

type Context = {
  pg: ReturnType<typeof isolatedPostgres>; order: string; serviceSql: (query: string) => string;
  reviewed: () => void; reviewedSql: (args: { actor?: string; digest?: string; payments?: never[]; target?: null }) => string;
  receipt: () => void; attempt: () => unknown; financialSnapshot: () => string;
};

export function orderCancellationCases({ pg, order, reviewed, reviewedSql, receipt, attempt, financialSnapshot, serviceSql }: Context) {
  describe('Cancel order and payment', () => {
    const line = uuid(801);
    const query = (options: Parameters<Context['reviewedSql']>[0] = {}, timestamp = "'2026-12-01T00:00:00Z'") =>
      reviewedSql(options).replace('pos_checkout_cancel_reviewed', 'pos_cancel_order_and_payment').slice(0, -1) + `,${timestamp})`;
    const run = (sql = query()) => JSON.parse(pg.db(serviceSql(sql)));
    beforeEach(() => {
      const lock = migration('20261216023000_billing_usage_license_lock.sql');
      pg.db(lock.slice(lock.indexOf('CREATE OR REPLACE FUNCTION public.lock_site_license(')).split('$$;')[0] + '$$;');
      pg.db(`ALTER TABLE public.sale_orders ADD COLUMN metadata jsonb;
        UPDATE public.sale_orders SET origin_location_id='${registerIds.location}',updated_at='2026-12-01T00:00:00Z';
        ALTER TABLE public.settings ADD COLUMN commerce jsonb;
        CREATE TABLE public.catalog_items(id uuid,site_id uuid,track_inventory boolean);
        CREATE TABLE public.sale_order_items(id uuid PRIMARY KEY,sale_order_id uuid,site_id uuid,catalog_item_id uuid,
          quantity numeric,status text,metadata jsonb,shipment_id uuid);
        CREATE TABLE public.shipments(id uuid,sale_order_id uuid,site_id uuid,origin_location_id uuid,status text,stock_decremented boolean);
        CREATE TABLE public.reservations(site_id uuid,sale_order_item_id uuid,status text);
        CREATE TABLE public.entitlements(site_id uuid,source_type text,source_id uuid,status text,updated_at timestamptz);
        CREATE FUNCTION public.user_can_access_location(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
        CREATE FUNCTION public.is_self_service_order_items(jsonb) RETURNS boolean LANGUAGE sql AS
          $$ SELECT $1 @> '[{"metadata":{"self_service":true}}]'::jsonb $$;`);
      pg.db(migration('20261114000000_order_line_inventory_receipts.sql'));
      pg.db(migration('20261220014000_pos_cancel_order_and_payment.sql'));
      pg.db(`INSERT INTO public.sale_order_items VALUES ('${line}','${order}','${ids.site}',NULL,1,'new','{}',NULL);
        INSERT INTO public.shipments VALUES ('${uuid(802)}','${order}','${ids.site}',NULL,'pending',false);
        INSERT INTO public.reservations VALUES ('${ids.site}','${line}','active');
        INSERT INTO public.entitlements VALUES ('${ids.site}','purchase','${order}','active',NULL);`);
    });

    it('atomically closes the unpaid ticket and attempt, including fulfillment and inventory, exactly once', () => {
      reviewed();
      expect(() => pg.call(query(), ids.collaborator)).toThrow('permission denied');
      expect(run(query({ actor: ids.owner })).state).toBe('identity_conflict');
      expect(run(query({ digest: 'c'.repeat(64) })).state).toBe('review_required');
      const result = run();
      expect(result).toEqual({ state: 'rejected', orderId: order, saleId: null, orderCancelled: true });
      expect(attempt()).toMatchObject({ state: 'rejected', cancelled_order: true, cancelled_by: ids.collaborator });
      for (const table of ['sale_orders', 'sale_order_items', 'reservations', 'shipments']) {
        expect(pg.db(`SELECT status FROM public.${table}`)).toBe('cancelled');
      }
      expect(pg.db(`SELECT status FROM public.sales WHERE id='${registerIds.sale}'`)).toBe('cancelled');
      expect(pg.db('SELECT status FROM public.entitlements')).toBe('revoked');
      expect(pg.db('SELECT restock_requested FROM public.order_line_inventory_receipts')).toBe('t');
      const after = financialSnapshot();
      expect(run(query({}, 'NULL'))).toEqual(result);
      expect(financialSnapshot()).toBe(after);
    });

    it.each([
      `UPDATE public.sale_orders SET updated_at=clock_timestamp()`,
      `UPDATE public.sales SET amount_due=75 WHERE id='${registerIds.sale}'`,
      `UPDATE public.sales SET source='shop'`,
      `UPDATE public.shipments SET status='delivered'`,
      `UPDATE public.sale_orders SET metadata='{"marketplace":{}}'`,
      `UPDATE public.order_line_inventory_receipts SET review_required=true`,
    ])('refuses and rolls back both changes: %s', change => {
      reviewed(); pg.db(change);
      const before = financialSnapshot(), original = attempt();
      expect(run().state).toBe('review_required');
      expect(financialSnapshot()).toBe(before);
      expect(attempt()).toEqual(original);
      expect(pg.db('SELECT status FROM public.sale_order_items')).toBe('new');
    });

    it('cancels a verified reviewed unpaid edit but refuses a stale order snapshot', () => {
      reviewed();
      expect(run(query({ payments: [] }, 'NULL')).state).toBe('review_required');
      expect(attempt()).toMatchObject({ state: 'review_required' });
      expect(run(query({ payments: [] }))).toMatchObject({ orderCancelled: true, state: 'rejected', orderId: order });
      expect(pg.db('SELECT status FROM public.sale_orders')).toBe('cancelled');
    });

    it('recovers a receipt rather than cancelling or clearing it', () => {
      reviewed(); receipt();
      const before = financialSnapshot();
      expect(run().state).toBe('payment_recorded');
      expect(financialSnapshot()).toBe(before);
      expect(attempt()).toMatchObject({ state: 'review_required' });
    });

    it('does not upgrade a cleared payment into a cancelled order on a stale second click', () => {
      reviewed();
      const before = financialSnapshot();
      expect(run(reviewedSql({})).state).toBe('rejected');
      expect(run().state).toBe('review_required');
      expect(financialSnapshot()).toBe(before);
      expect(attempt()).toMatchObject({ cancelled_order: false });
    });

    it('retires an unsubmitted draft without modifying any order', () => {
      const before = financialSnapshot();
      expect(run(query({ target: null, payments: [] }, 'NULL'))).toMatchObject({ state: 'rejected', orderCancelled: true, orderId: null });
      expect(financialSnapshot()).toBe(before);
    });
  });
}