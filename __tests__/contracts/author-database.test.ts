/** @jest-environment node */
import { actorSql, ids, installSiteFixture, isolatedPostgres, migration, postgresAvailable, uuid } from '../security/isolated-postgres'

const pg = isolatedPostgres()
const { site,owner,admin,foreign,otherSite,collaborator } = ids
const lead = uuid(50), quote = uuid(51)
const run = (sql:string,user=owner) => pg.db(actorSql(sql,user).replace('"role":','"is_anonymous":false,"role":'))
const insert = `INSERT INTO sales_contract_library(site_id,kind,title,body)
  VALUES ('${site}','clause','Term','Start on {{contract.start_date}}.') RETURNING id`
const source = `SELECT sales_contract_author_quote('${site}','${quote}')`

;(postgresAvailable ? describe : describe.skip)('Private sales contract authoring',() => {
  beforeAll(() => {
    pg.start()
    installSiteFixture(pg.db)
    pg.db(`ALTER TABLE site_members ADD blocked_screens text[] DEFAULT '{}', ADD license_suspended boolean DEFAULT false,
      ADD restrict_to_assigned_only boolean DEFAULT false;
      CREATE FUNCTION current_user_has_location_restrictions() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE TABLE leads(id uuid PRIMARY KEY,site_id uuid,name text);
      CREATE TABLE deals(id uuid PRIMARY KEY,site_id uuid);
      CREATE TABLE deal_leads(deal_id uuid,lead_id uuid);
      CREATE TABLE catalog_items(id uuid PRIMARY KEY,site_id uuid,name text,is_recurring boolean,currency text);
      CREATE TABLE quotations(id uuid PRIMARY KEY,site_id uuid,lead_id uuid,deal_id uuid,purpose text,status text,
        valid_until timestamptz,total numeric,subtotal numeric,discount_total numeric,tax_total numeric,currency text);
      CREATE TABLE quotation_items(id uuid PRIMARY KEY,quotation_id uuid,catalog_item_id uuid,name text,quantity int,unit_price numeric);
      CREATE TABLE subscriptions(id uuid PRIMARY KEY,site_id uuid,lead_id uuid,catalog_item_id uuid,status text,amount numeric,currency text);
      GRANT SELECT ON leads,deals,deal_leads,quotations,quotation_items,catalog_items,subscriptions TO authenticated;
      INSERT INTO leads VALUES ('${lead}','${site}','Buyer');
      INSERT INTO quotations VALUES ('${quote}','${site}','${lead}',NULL,'sales','accepted',now()+interval '1 day',21,20,1,2,'USD');
      INSERT INTO quotation_items VALUES (gen_random_uuid(),'${quote}',NULL,'Support',2,10);`)
    pg.db(migration('20261123233000_workspace_screen_scope.sql'))
    pg.db(migration('20261227120000_sales_contracts.sql'))
    pg.db(migration('20261227141000_contract_author.sql'))
  },30000)
  afterAll(() => pg.stop())

  test('denies anonymous, blocked, non-admin and foreign users; no forged site or approval',() => {
    const id = run(insert)
    const read = `SELECT status FROM sales_contract_library WHERE id='${id}'`
    expect(run(read,admin)).toBe('draft')
    for (const actor of [foreign,collaborator]) {
      expect(run(read,actor)).toBe('')
      expect(() => run(insert,actor)).toThrow()
    }
    expect(() => pg.call(read,owner,'anon')).toThrow()
    expect(() => run(insert.replace(site,otherSite))).toThrow()
    expect(() => run(insert.replace('body)','body,status)').replace(".') RETURNING",".','approved') RETURNING"))).toThrow()
    expect(() => run(`UPDATE sales_contract_library SET approved_by='${admin}'`)).toThrow()
    pg.db(`UPDATE site_members SET blocked_screens='{salesContracts}' WHERE user_id='${admin}'`)
    try { expect(run(read,admin)).toBe('') } finally { pg.db(`UPDATE site_members SET blocked_screens='{}'`) }
  })

  test('requires explicit withdrawal and a fresh revision to edit approved text; archival is final',() => {
    const id = run(insert.replace('clause','template'))
    const edit = (changes:string) => run(`UPDATE sales_contract_library SET ${changes} WHERE id='${id}'
      RETURNING revision,status,approved_by`,admin)
    expect(() => edit("status='approved'")).toThrow()
    expect(() => edit("status='approved',body='Changed',expected_revision=1")).toThrow()
    expect(edit("status='approved',expected_revision=1")).toBe(`2|approved|${admin}`)
    expect(() => edit("status='draft',expected_revision=1")).toThrow()
    expect(() => edit("body='Changed',expected_revision=2")).toThrow()
    expect(edit("status='draft',expected_revision=2")).toBe('3|draft|')
    expect(edit("body='Changed',expected_revision=3")).toBe('4|draft|')
    expect(edit("status='archived',expected_revision=4")).toBe('5|archived|')
    expect(edit("status='draft',expected_revision=5")).toBe('')
  })

  test('quote context checks access, expiration, purpose, source linkage and complete arithmetic',() => {
    const original = JSON.parse(run(source))
    expect(original).toEqual({currency:'USD',total:'21',snapshot:expect.stringMatching(/^[a-f0-9]{64}$/),lines:[{name:'Support',recurring:null}]})
    pg.db('UPDATE quotation_items SET quantity=4, unit_price=5')
    expect(JSON.parse(run(source)).snapshot).not.toBe(original.snapshot)
    expect(run(source,foreign)).toBe('')
    expect(run(source.replace(site,otherSite))).toBe('')
    for (const change of ["status='draft'","purpose='purchase'","valid_until=now()",'total=22',`lead_id='${uuid(70)}'`]) {
      expect(pg.db(`BEGIN; UPDATE quotations SET ${change}; ${actorSql(source,owner).replace('"role":','"is_anonymous":false,"role":')}; ROLLBACK;`)).toBe('')
    }
    pg.db('UPDATE quotation_items SET quantity=1')
    expect(run(source)).toBe('')
  })
})