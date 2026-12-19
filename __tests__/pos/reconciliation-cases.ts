import { ids, migration, uuid, type isolatedPostgres } from '../security/isolated-postgres';
import { registerIds, openSql, payment, savePayments } from './register-postgres-fixture';

type Context = {
  pg: ReturnType<typeof isolatedPostgres>; order: string; serviceSql: (sql: string) => string;
  reviewed: () => void; claim: () => unknown; receipt: () => void; cancelOrder: () => void;
  transitionSql: (state?: string) => string; attempt: () => unknown; financialSnapshot: () => string;
  reviewedSql: (args: { actor?: string; digest?: string; payments?: never[]; target?: null; atomic?: boolean }) => string;
};

export function reconciliationCases({ pg, order, reviewed, claim, receipt, cancelOrder, attempt,
  financialSnapshot, serviceSql, reviewedSql, transitionSql }: Context) {
  describe('automatic checkout reconciliation', () => {
    const sql = (args: Parameters<Context['reviewedSql']>[0] = {}) => reviewedSql(args)
      .replace('pos_checkout_cancel_reviewed', 'pos_reconcile_checkout').replace("'Wrong tender',", '').slice(0, -1) +
      `,'${args.payments ? 'send' : 'pay'}')`;
    const run = (query = sql()) => JSON.parse(pg.db(serviceSql(query)));
    const result = { success: true, orderId: order, saleId: registerIds.sale, orderNumber: 'ABC', publicAccessToken: 'private',
      notes: 'internal', quotationCompleted: false, inventoryReviewRequired: true };
    const checkpoint = () => {
      claim(); pg.db(serviceSql(transitionSql()));
      pg.db(serviceSql(transitionSql('review_required').slice(0, -1) + `,'${order}','${registerIds.sale}','${JSON.stringify(result)}')`));
    };
    beforeEach(() => {
      pg.db(`ALTER TABLE public.pos_client_mutations ADD COLUMN kind text, ADD COLUMN sale_id uuid, ADD COLUMN result jsonb;
        CREATE UNIQUE INDEX mutation_key ON public.pos_client_mutations(site_id,client_mutation_id);`);
      pg.db(migration('20261220014000_pos_cancel_order_and_payment.sql'));
      pg.db(migration('20261220015000_pos_reconcile_checkout.sql'));
    });

    it('does not steal active work, accept foreign actors or infer a missing admission from a lost response', () => {
      expect(() => pg.call(sql(), ids.collaborator)).toThrow('permission denied');
      expect(run().state).toBe('not_found');
      expect(pg.db('SELECT count(*) FROM public.pos_checkout_attempts')).toBe('0');
      claim(); expect(run().state).toBe('processing');
      pg.db(serviceSql(transitionSql()));
      const before = attempt();
      expect(run().state).toBe('processing');
      expect(run(sql({ actor: ids.owner })).state).toBe('review_required');
      expect(run(sql({ digest: 'b'.repeat(64) })).state).toBe('review_required');
      expect(attempt()).toEqual(before);
    });

    it.each([true, false])('closes only a proven uncommitted atomic payment (cancelled=%s)', cancelled => {
      reviewed(); if (cancelled) cancelOrder();
      const before = financialSnapshot();
      expect(run(sql({ atomic: false })).state).toBe('review_required');
      const decision = run();
      expect(decision).toEqual({ state: 'rejected', orderId: order, saleId: null, ...(cancelled && { orderCancelled: true }) });
      expect(run()).toEqual(decision);
      expect(attempt()).toMatchObject({ state: 'rejected', cancelled_order: cancelled });
      expect(financialSnapshot()).toBe(before);
    });

    it('closes only a uniquely matched cancelled send and preserves its order link', () => {
      const query = sql({ target: null, payments: [] });
      pg.db(serviceSql(`SELECT public.pos_checkout_claim('${ids.site}','cancel-checkout','${ids.collaborator}',NULL,'${'a'.repeat(64)}','${uuid(210)}')`));
      pg.db(serviceSql(transitionSql()));
      pg.db(`UPDATE public.sale_orders SET created_at=clock_timestamp(), created_by_user_id='${ids.collaborator}',
        origin_location_id='${registerIds.location}',items='[{"id":"${ids.item}","quantity":2,"metadata":{"client_line_key":"${uuid(676)}"}}]'`);
      pg.db(serviceSql(transitionSql('review_required')));
      expect(run(query).state).toBe('review_required');
      cancelOrder();
      expect(run(query.replace(uuid(676), uuid(677))).state).toBe('review_required');
      const before = financialSnapshot();
      expect(run(query)).toMatchObject({ state: 'rejected', orderCancelled: true, orderId: order });
      expect(financialSnapshot()).toBe(before);
    });

    it('requires both the original receipts and a server checkpoint; repairs only the result records', () => {
      checkpoint();
      expect(run().state).toBe('review_required');
      pg.call(openSql(), ids.collaborator);
      pg.call(savePayments([payment({ recorded_by: ids.collaborator, amount: 10, tendered: 10, change: 0 })]), ids.collaborator);
      const before = financialSnapshot();
      expect(run(sql().replace('"amount":10', '"amount":11')).state).toBe('review_required');
      const recovered = run();
      expect(recovered).toEqual({ state: 'completed', orderId: order, saleId: registerIds.sale,
        result: { success: true, orderId: order, saleId: registerIds.sale, orderNumber: 'ABC', inventoryReviewRequired: true } });
      expect(run()).toEqual(recovered);
      expect(pg.db('SELECT count(*) FROM public.pos_client_mutations')).toBe('1');
      expect(financialSnapshot()).toBe(before);
    });

    it('never infers completed fulfillment from an exact receipt and client mutation alone', () => {
      reviewed(); receipt();
      pg.db(`INSERT INTO public.pos_client_mutations VALUES ('${ids.site}','cancel-checkout','${order}','checkout','${registerIds.sale}','${JSON.stringify(result)}')`);
      const before = attempt();
      expect(run().state).toBe('review_required');
      expect(attempt()).toEqual(before);
    });

    it('leaves partial and contradictory payments for review', () => {
      reviewed();
      pg.db(`UPDATE public.sales SET amount_due=90 WHERE id='${registerIds.sale}'`);
      expect(run().state).toBe('review_required');
      receipt();
      expect(run().state).toBe('review_required');
      expect(attempt()).toMatchObject({ state: 'review_required' });
    });

    it('fences a never-admitted duplicate only after a different completed attempt and independent receipts cover the sale', () => {
      pg.call(openSql(), ids.collaborator);
      pg.call(savePayments([payment({ payment_id: uuid(777), recorded_by: ids.collaborator, amount: 100, tendered: 100, change: 0 })]), ids.collaborator);
      pg.db(`UPDATE public.sales SET amount_due=0,status='completed' WHERE id='${registerIds.sale}'`);
      expect(run().state).toBe('review_required');
      pg.db(`INSERT INTO public.pos_checkout_attempts(site_id,client_mutation_id,actor_id,requested_order_id,order_id,sale_id,
        fingerprint,owner_token,state,result) VALUES('${ids.site}','other','${ids.owner}','${order}','${order}',
        '${registerIds.sale}','other','${uuid(888)}','completed','${JSON.stringify(result)}')`);
      const before = financialSnapshot();
      expect(run()).toEqual({ state: 'rejected', orderId: order, saleId: null });
      expect(financialSnapshot()).toBe(before);
      expect(pg.db("SELECT state FROM public.pos_checkout_attempts WHERE client_mutation_id='other'")).toBe('completed');
    });
  });
}