/** @jest-environment node */
import { readFileSync } from 'node:fs'
import { licensePostgres, licensePostgresAvailable, licenseUuid as uuid, licenseActor } from '../security/site-license-postgres'

const pg = licensePostgres()
const [site, owner, reader, outsider, vendor, tx, receipt, location, hidden, legacy] = Array.from({length: 10}, (_, i) => uuid(i+1))
const call = (sql: string, actor = owner) => pg.db(licenseActor(sql, actor))
const create = (id = tx, amount = '40', more = '') => `SELECT create_expense_payable('${site}','${id}','${vendor}','fixed',${amount},'USD','operating','2026-01-01'${more})`
const settle = (id = receipt, amount = 20, transaction = tx) => `SELECT settle_expense_payable('${site}','${transaction}','${id}',${amount})`
const state = () => JSON.parse(pg.db(`SELECT row_to_json(t) FROM transactions t WHERE id='${tx}'`))
const write = (set: string) => `UPDATE transactions SET ${set} WHERE id='${tx}'`

;(licensePostgresAvailable ? describe : describe.skip)('standalone payable lifecycle in disposable PostgreSQL', () => {
  beforeAll(() => {
    pg.start()
    pg.db(`CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO authenticated,anon;
      CREATE FUNCTION public.user_can(s uuid,c text) RETURNS boolean LANGUAGE sql AS $$
        SELECT s='${site}' AND (auth.uid()='${owner}' OR (auth.uid()='${reader}' AND c='select')) $$;
      CREATE TABLE companies (id uuid PRIMARY KEY);
      ${['locations','catalog_items','catalog_categories','campaigns','leads'].map(t => `CREATE TABLE ${t} (id uuid PRIMARY KEY, site_id uuid);`).join(' ')}
      CREATE TABLE transactions(id uuid PRIMARY KEY,site_id uuid NOT NULL,user_id uuid NOT NULL, type text NOT NULL,
        amount numeric NOT NULL,description text,date date NOT NULL,currency text,category text,company_id uuid,
        command_id uuid,sale_order_id uuid,segment_id uuid,location_id uuid,campaign_id uuid,lead_id uuid,
        catalog_item_id uuid,catalog_category_id uuid,accounting_state text DEFAULT 'pending',updated_at timestamptz DEFAULT now());
      ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
      CREATE POLICY legacy_permissive ON transactions USING (true) WITH CHECK (true);
      CREATE POLICY deny_location ON transactions AS RESTRICTIVE TO authenticated USING (location_id IS DISTINCT FROM '${hidden}'::uuid);
      GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated,anon;
      INSERT INTO companies VALUES ('${vendor}'); INSERT INTO locations VALUES ('${location}','${site}'),('${hidden}','${site}');
      INSERT INTO transactions(id,site_id,user_id,type,amount,date,currency) VALUES ('${legacy}','${site}','${owner}','fixed',17,current_date,'USD')`)
    pg.db(readFileSync('supabase/migrations/20261205010000_expense_payables.sql','utf8'))
  }, 30000)
  afterAll(() => pg.stop())
  beforeEach(() => { pg.db(`TRUNCATE transactions; INSERT INTO transactions(id,site_id,user_id,type,amount,date) VALUES ('${legacy}','${site}','${owner}','fixed',7,current_date)`) })

  it('requires a new, authorized standalone source, validates attribution and leaves ordinary expenses alone', () => {
    expect(() => call(create(), reader)).toThrow('Not authorized')
    expect(() => call(create(), outsider)).toThrow('Not authorized')
    expect(() => call(create(tx,'40',`,NULL,NULL,NULL,'${hidden}'`))).toThrow('row-level security')
    expect(() => call(create(tx,'40',`,NULL,NULL,'${hidden}'`))).toThrow('attribution unavailable')
    expect(() => call(create(tx,'0.001'))).toThrow('check constraint')
    expect(() => call(create().replace("'USD'", "'XYZ'"))).toThrow('check constraint')
    expect(() => call(create().replace("'fixed'", "'unknown'"))).toThrow('check constraint')
    expect(() => call(create(legacy))).toThrow('conflicts')
    expect(() => call(`UPDATE transactions SET payable_vendor_company_id='${vendor}' WHERE id='${legacy}'`)).toThrow('designation')
    expect(() => call(settle(receipt,1,legacy))).toThrow('unavailable')
    expect(call(create())).toBe(tx)
    expect(call(create())).toBe(tx)
    expect(state()).toMatchObject({ amount: 40, company_id: vendor, payable_due_date: null, payable_amount_due: 40, payable_payments: [], user_id: owner })
    expect(() => call(create(tx,'41'))).toThrow('conflicts')
    expect(call(`SELECT count(*) FROM transactions WHERE id='${tx}'`, outsider)).toBe('0')
    expect(pg.call(`SELECT count(*) FROM transactions WHERE id='${tx}'`,owner,'anon')).toBe('0')
    expect(call(`SELECT count(*) FROM transactions WHERE id='${tx}'`, reader)).toBe('1')
  })

  it('serializes concurrent payments, including replay; a full settlement does not create a second expense', async () => {
    call(create())
    pg.db(write("accounting_state='posted'"))
    const before = state()
    await Promise.all([1,2,3].map(() => pg.concurrent(licenseActor(settle(receipt,25),owner))))
    const after = state()
    expect(after).toMatchObject({ amount:40, payable_amount_due:15, accounting_state:'pending', payable_payments:[{
      id: receipt, recorded_by: owner, date: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), currency:'USD', amount:25,
    }] })
    expect(after.updated_at).not.toBe(before.updated_at)
    expect(() => call(settle(receipt,24))).toThrow('conflicts')
    const results = await Promise.allSettled([uuid(101),uuid(102)].map(id => pg.concurrent(licenseActor(settle(id,15),owner))))
    expect(results.map(result => result.status).sort()).toEqual(['fulfilled','rejected'])
    expect(state().payable_amount_due).toBe(0)
    expect(state().payable_payments).toHaveLength(2)
    expect(call('SELECT count(*) FROM transactions WHERE payable_vendor_company_id IS NOT NULL')).toBe('1')
    expect(call(create())).toBe(tx)
  })

  it('guards direct SQL, not just the actions, and preserves the source on failure', () => {
    call(create())
    for (const set of [`payable_amount_due=0`, `amount=100`, `payable_vendor_company_id=NULL`,
      `currency='EUR'`, `sale_order_id='${receipt}'`, `accounting_state='posted'`]) expect(() => call(write(set))).toThrow()
    expect(() => call(`DELETE FROM transactions WHERE id='${tx}'`)).toThrow('audit')
    expect(() => call('TRUNCATE transactions')).toThrow('permission denied')
    const append = (n: number) => `payable_payments=payable_payments || '[{"id":"${receipt}","amount":${n},"currency":"GBP","date":"2000-01-01","recorded_by":"${outsider}"}]'::jsonb`
    expect(() => call(write(append(1)),reader)).toThrow('Not authorized')
    expect(() => call(settle(), outsider)).toThrow('Not authorized')
    expect(() => call(settle().replace(site,uuid(100)))).toThrow('Not authorized')
    expect(() => call(write(append(41)))).toThrow('Invalid')
    expect(() => call(write(append(0.009)))).toThrow('Invalid')
    pg.db(write("accounting_state='unpublished'"))
    call(write(append(5)))
    expect(state()).toMatchObject({ accounting_state:'unpublished', payable_amount_due:35,
      payable_payments:[{ id:receipt, amount:5, currency:'USD', recorded_by:owner }] })
    expect(() => call(write("payable_payments='[]'"))).toThrow('append-only')
    expect(() => call(write(append(5)))).toThrow('duplicate')
  })
})
