/** @jest-environment node */
import { actorSql, ids, installSiteFixture, isolatedPostgres, migration, postgresAvailable, uuid } from '../security/isolated-postgres'

const {site,owner,admin,foreign,otherSite,collaborator} = ids
const lead=uuid(50), quote=uuid(51), plan=uuid(52), item=uuid(53), instance=uuid(54), action=uuid(55)
const pg = isolatedPostgres()
const as = (sql:string, user=owner) => actorSql(sql,user).replace('"role":','"is_anonymous":false,"role":')
const run = (sql:string,user=owner) => pg.db(as(sql,user))
const insert = `INSERT INTO sales_contracts(site_id,title,body,recipients,lead_id,status)
  VALUES ('${site}','Agreement','Services',ARRAY['Buyer'],'${lead}','draft') RETURNING id`
const proof = 'a'.repeat(64)
function tool(name:string,input:object,key=proof) {
  return `SELECT sales_contract_assistant('${site}','${instance}','${action}','${key}','${name}','${JSON.stringify(input)}')`
}

;(postgresAvailable ? describe : describe.skip)('Commercial contract access and immutable revisions', () => {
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
      CREATE TABLE sales(site_id uuid,lead_id uuid,subscription_id uuid,status text,currency text,amount_due numeric);
      GRANT SELECT ON leads,deals,deal_leads,quotations,quotation_items,catalog_items,subscriptions,sales TO authenticated;
      INSERT INTO leads VALUES ('${lead}','${site}','Acme'),('${uuid(60)}','${otherSite}','Other');
      INSERT INTO catalog_items VALUES ('${item}','${site}','Plan',true,'USD');
      INSERT INTO quotations VALUES ('${quote}','${site}','${lead}',NULL,'sales','accepted',now()+interval '1 day',40,40,0,0,'USD');
      INSERT INTO quotation_items VALUES (gen_random_uuid(),'${quote}','${item}','Plan',2,20);
      INSERT INTO subscriptions VALUES ('${plan}','${site}','${lead}','${item}','active',20,'USD');
      INSERT INTO sales VALUES ('${site}','${lead}','${plan}','pending','USD',10),('${site}','${lead}',null,'pending','USD',90);
      CREATE TABLE remote_instances(id uuid,site_id uuid,user_id uuid,is_archived boolean);
      CREATE TABLE instance_logs(id uuid,site_id uuid,instance_id uuid,user_id uuid,created_at timestamptz,log_type text,trusted_user_action boolean,details jsonb);
      CREATE SCHEMA screen_turn_private;
      CREATE FUNCTION screen_turn_private.require_native_head(uuid,uuid,timestamptz,boolean) RETURNS void LANGUAGE plpgsql AS $$
        BEGIN IF $2 <> '${action}' THEN RAISE insufficient_privilege; END IF; END $$;
      INSERT INTO remote_instances VALUES ('${instance}','${site}','${owner}',false);
      INSERT INTO instance_logs VALUES ('${action}','${site}','${instance}','${owner}',now(),'user_action',true,
        jsonb_build_object('assistant_owner_hash',encode(sha256(convert_to('${proof}','UTF8')),'hex')) ||
        '{"status":"running","prompt_source":"assistant_route","lead_bulk_user_session":true,"execution_mode":"direct",
        "assistant_recovery":{"respawnCount":0,"inFlight":true,"execution":{"callerSource":"interactive","catalogUserSession":true,"executionMode":"direct"}}}');`)
    pg.db(migration('20261123233000_workspace_screen_scope.sql'))
    pg.db(migration('20261227120000_sales_contracts.sql'))
    pg.db(migration('20261227120100_sales_contract_assistant.sql'))
    pg.db(migration('20261227150000_contract_envelopes.sql'))
    pg.db(migration('20261227150300_contract_workspace.sql'))
    pg.db(migration('20261227150800_contract_ask_progress.sql'))
  },30000)
  afterAll(() => pg.stop())

  test('rejects other tenants, assigned-only, blocked and unauthorized actors', () => {
    expect(run(`SELECT sales_contract_access('${site}')`,admin)).toBe('t')
    for (const actor of [foreign,collaborator]) expect(() => run(insert,actor)).toThrow()
    expect(() => run(insert.replace(lead,uuid(60)))).toThrow()
    expect(() => pg.call('SELECT * FROM sales_contracts',owner,'anon')).toThrow()
    for (const change of ["blocked_screens='{salesContracts}'", "blocked_screens='{}',restrict_to_assigned_only=true"]) {
      pg.db(`UPDATE site_members SET ${change} WHERE user_id='${admin}'`)
      expect(() => run(insert,admin)).toThrow()
    }
    expect(() => run(`UPDATE sales_contracts SET terms='{}'`)).toThrow()
    expect(() => run(`INSERT INTO sales_contracts DEFAULT VALUES`)).toThrow()
  })

  test('competing saves create one new revision; no unguarded write or direct signing', async () => {
    const id=run(insert)
    const update=`UPDATE sales_contracts SET body='Revised',expected_revision=1 WHERE id='${id}' RETURNING revision`
    const attempts = await Promise.allSettled([pg.concurrent(as(update)),pg.concurrent(as(update))])
    expect(attempts.filter(x=>x.status==='fulfilled')).toHaveLength(1)
    expect(() => run(`UPDATE sales_contracts SET title='Other' WHERE id='${id}'`)).toThrow()
    expect(() => run(`UPDATE sales_contracts SET status='signed',expected_revision=2 WHERE id='${id}'`)).toThrow()
    expect(run(`SELECT count(*) FROM sales_contract_versions WHERE contract_id='${id}'`)).toBe('2')
    expect(run('SELECT count(*) FROM sales_contract_versions',foreign)).toBe('0')
    expect(() => run('DELETE FROM sales_contract_versions')).toThrow()
    expect(JSON.parse(run(tool('sales_contract_review',{ action:'compare',id,revision:2,previous:1 })))).toEqual({
      revision:2,characters:7,recipients:1,unresolved:false,changed:true })
    expect(() => run(tool('sales_contract_review',{ action:'check',id,revision:1 }))).toThrow()
    expect(run(`UPDATE sales_contracts SET status='review',expected_revision=2 WHERE id='${id}' RETURNING revision`)).toBe('3')
    expect(() => run(`UPDATE sales_contracts SET body='Override',expected_revision=3 WHERE id='${id}'`)).toThrow()
  })

  test('only the sales source supplies terms; changed lines cannot silently reprice a draft', () => {
    const preview=tool('sales_contract_draft',{action:'preview',quotation_id:quote})
    expect(JSON.parse(run(preview))).toEqual({path:`/contracts/new?quote=${quote}`,saved:false})
    const id=run(insert.replace('title,body','quotation_id,title,body').replace("'Agreement'",`'${quote}','Quotation agreement'`))
    expect(run(`SELECT terms->>'amount' FROM sales_contracts WHERE id='${id}'`)).toBe('40')
    pg.db(`UPDATE quotation_items SET unit_price=30`)
    expect(() => run(`UPDATE sales_contracts SET expected_revision=1,status='review' WHERE id='${id}'`)).toThrow()
    expect(JSON.parse(run(`SELECT list_sales_contracts('${site}','Quotation','all','updated_at',1)`)).count).toBe(1)
    pg.db(`UPDATE quotations SET purpose='procurement'`)
    expect(() => run(preview)).toThrow()
    expect(run(`SELECT count(*) FROM sales_contracts WHERE id='${id}'`)).toBe('0')
  })

  test('deal contacts, renewal windows and review requirements are verified in SQL', () => {
    const deal=uuid(88)
    pg.db(`INSERT INTO deals VALUES ('${deal}','${site}')`)
    const statement=insert.replace('title,body','deal_id,renewal,title,body').replace("'Agreement'",`'${deal}','2027-02-15','Renewal'`)
    expect(() => run(statement)).toThrow()
    pg.db(`INSERT INTO deal_leads VALUES ('${deal}','${lead}')`)
    const id=run(statement)
    const due={action:'renewals_due',from:'2027-02-01',to:'2027-03-01'}
    expect(JSON.parse(run(tool('sales_contracts',due))).rows.map((row:{id:string})=>row.id)).toEqual([id])
    expect(() => run(tool('sales_contracts',{...due,to:'2028-01-01'}))).toThrow()
    expect(() => run(`UPDATE sales_contracts SET expected_revision=1,status='review',body='{{scope}}' WHERE id='${id}'`)).toThrow()
    expect(JSON.parse(run(tool('sales_contract_draft',{action:'propose_revision',id,revision:1})))).toEqual({path:`/contracts/${id}`,saved:false})
    pg.db('DELETE FROM deal_leads')
    expect(run(`SELECT count(*) FROM sales_contract_versions WHERE contract_id='${id}'`)).toBe('0')
  })

  test('private Ask returns only structural checks and counts for the linked plan', () => {
    const id=run(insert.replace('title,body','subscription_id,title,body').replace("'Agreement'",`'${plan}','Private title'`))
    const read=tool('sales_contracts',{ action:'get',id })
    expect(JSON.parse(run(read))).toEqual({ rows:[{id,revision:1,status:'draft',signing:null,renewal:null,has_quote:false,has_subscription:true}],more:false })
    expect(JSON.parse(run(tool('sales_contract_billing',{action:'status',id,revision:1})))).toEqual({ linked:true,issued:1,outstanding:1,currency:'USD' })
    expect(() => run(tool('sales_contracts',{action:'list'},'b'.repeat(64)))).toThrow()
    expect(() => run(tool('sales_contracts',{action:'send',id}))).toThrow()
    expect(() => run(read,foreign)).toThrow()
    pg.db("UPDATE instance_logs SET details=details||'{\"status\":\"completed\"}'")
    expect(() => run(read)).toThrow()
  })
})