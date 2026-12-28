/** @jest-environment node */
import {createHash,randomBytes} from 'node:crypto'
import {PDFDocument} from 'pdf-lib'
import {renderAgreement,renderFinal} from '@/app/contracts/signing/pdf'
import {consent,defaultPlan,initialParties} from '@/app/contracts/signing/schema'
import {actorSql,ids,installSiteFixture,isolatedPostgres,migration,postgresAvailable,uuid} from '../security/isolated-postgres'
const pg=isolatedPostgres()
const {site,owner,foreign}=ids
const key=randomBytes(32).toString('base64url')
const lead=uuid(70),quote=uuid(71),item=uuid(72)
const file=Buffer.from('%PDF-1.7\n'+'test'.repeat(40))
const digest=createHash('sha256').update(file).digest('hex')
const sql=(data:unknown)=>`'${JSON.stringify(data).replaceAll("'","''")}'::jsonb`
const run=(statement:string,user=owner)=>pg.db(actorSql(statement,user).replace('"role":','"is_anonymous":false,"role":'))
const guest=(query:string)=>JSON.parse(pg.db(`SET ROLE anon; SELECT ${query}`)||'null')
const dispatch=(op:string,id:string|null,data:object={})=>guest(`contract_dispatch('${key}','${op}',${id?`'${id}'`:'NULL'},${sql(data)})`)
const receive=(token:string,op:string,data:object={})=>guest(`contract_recipient('${key}','${token}','${op}',${sql(data)})`)
const claim=(id:string)=>{
  const token=randomBytes(24).toString('base64url')
  const result=dispatch('claim',id,{token})
  if(!result) throw Error('Expected a queued invitation')
  dispatch('receipt',result.id,{ok:true})
  return {token,...result}
}
function verify(token:string) {
  const session=randomBytes(24).toString('base64url')
  receive(token,'challenge',{code:'12345678'})
  expect(receive(token,'verify',{code:'12345678',session})).toEqual({verified:true})
  return session
}
const accept=(session:string)=>receive(session,'accept',{digest,consent:true,answers:['Agreed']})
function send(quotation:string|null=null,deposit=100,billing=!!quotation) {
  const id=run(`INSERT INTO sales_contracts(site_id,title,body,recipients,lead_id,status,quotation_id)
    VALUES ('${site}','Agreement','Services',ARRAY['Buyer','Director'],'${lead}','draft',${quotation?`'${quotation}'`:'NULL'}) RETURNING id`)
  run(`UPDATE sales_contracts SET status='review',expected_revision=1 WHERE id='${id}'`)
  const payload={document:file.toString('base64'),digest,days:7,ordered:true,consent:'I consent',
    plan:{mode:billing?'quote':'none',payer:billing?1:null,months:6,deposit,net:5},
    parties:['Buyer','Director'].map(name=>({name,email:`${name}@example.test`,role:'signer',fields:[{type:'signature'}]}))}
  const freeze=`SELECT contract_freeze('${key}','${site}','${id}',2,${sql(payload)})`
  expect(()=>run(freeze,foreign)).toThrow()
  const envelope=run(freeze)
  const manage=(op:string)=>JSON.parse(run(`SELECT contract_management('${key}','${site}','${id}',2,'${op}')`))
  const bill=(op:string)=>JSON.parse(run(`SELECT contract_billing('${key}','${site}','${id}',2,'${op}')`))
  return {id,envelope,manage,bill,freeze}
}

;(postgresAvailable?describe:describe.skip)('end-to-end signing RPCs',()=>{
  beforeAll(()=>{
    pg.start(); installSiteFixture(pg.db)
    pg.db(`ALTER TABLE site_members ADD blocked_screens text[] DEFAULT '{}', ADD license_suspended boolean DEFAULT false, ADD restrict_to_assigned_only boolean DEFAULT false;
      CREATE FUNCTION current_user_has_location_restrictions() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE FUNCTION current_user_has_site_location_restrictions(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
      CREATE TABLE leads(id uuid PRIMARY KEY,site_id uuid,name text,buyer_user_id uuid,email text DEFAULT 'buyer@example.test',
        personal_email text,company_id uuid,status text,position text,phone text);
      CREATE TABLE companies(id uuid PRIMARY KEY,name text);
      CREATE SCHEMA attendance_private;
      CREATE TABLE attendance_private.invites(site_id uuid, employee_id uuid, email text);
      CREATE TABLE attendance_private.reporting_lines(site_id uuid,employee_id uuid,manager_id uuid,effective_date date);
      CREATE TABLE locations(site_id uuid,id uuid,name text);
      CREATE TABLE attendance_employees(site_id uuid,id uuid,user_id uuid,display_name text,employment_active boolean,
        enrollment_state text,location_id uuid,job_title text,department text,employee_number text);
      CREATE FUNCTION attendance_is_admin(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT public.current_user_site_role($1) IN ('owner','admin') $$;
      CREATE TABLE suppliers(id uuid PRIMARY KEY,site_id uuid,name text,status text,company_id uuid);
      CREATE TABLE supplier_contacts(id uuid PRIMARY KEY,site_id uuid,supplier_id uuid,name text,email text,phone text,role text,is_primary boolean);
      GRANT SELECT ON companies,suppliers,supplier_contacts TO authenticated;
      CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,is_anonymous boolean,deleted_at timestamptz,banned_until timestamptz);
      INSERT INTO auth.users VALUES ('${foreign}','buyer@example.test',now(),false,null,null),('${owner}','buyer@example.test',now(),false,null,null);
      CREATE TABLE deals(id uuid PRIMARY KEY,site_id uuid);
      CREATE TABLE deal_leads(deal_id uuid,lead_id uuid);
      CREATE TABLE catalog_items(id uuid PRIMARY KEY,site_id uuid,name text,is_recurring boolean,currency text,metadata jsonb);
      CREATE TABLE quotations(id uuid PRIMARY KEY,site_id uuid,lead_id uuid,deal_id uuid,purpose text,status text,
        valid_until timestamptz,total numeric,subtotal numeric,discount_total numeric,tax_total numeric,currency text,location_id uuid,
        checkout_claim_id uuid,checkout_sale_id uuid,checkout_order_id uuid,buyer_user_id uuid);
      CREATE TABLE quotation_items(id uuid PRIMARY KEY,quotation_id uuid,catalog_item_id uuid,name text,quantity int,unit_price numeric);
      CREATE TABLE subscriptions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),site_id uuid,lead_id uuid,catalog_item_id uuid,status text,amount numeric,currency text,
        start_date timestamptz,next_billing_date timestamptz,end_date timestamptz,location_id uuid,buyer_user_id uuid,due_date date,updated_at timestamptz);
      CREATE TABLE sales(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),site_id uuid,user_id uuid,lead_id uuid,subscription_id uuid,quotation_id uuid UNIQUE,
        title text,amount numeric,amount_due numeric,currency text,status text,sale_date date,due_date date,buyer_user_id uuid,location_id uuid,source text,channel text,
        product_details jsonb,public_access_token text,public_access_token_expires_at timestamptz,public_access_token_revoked_at timestamptz);
      GRANT SELECT ON leads,deals,deal_leads,quotations,quotation_items,catalog_items,subscriptions,sales TO authenticated;
      INSERT INTO leads VALUES ('${lead}','${site}','Buyer','${foreign}');
      INSERT INTO catalog_items VALUES ('${item}','${site}','Plan',true,'MXN');
      INSERT INTO quotations VALUES ('${quote}','${site}','${lead}',null,'sales','accepted',now()+interval '1 day',38000,38000,0,0,'MXN');
      INSERT INTO quotation_items VALUES(gen_random_uuid(),'${quote}',null,'Setup',1,10000),(gen_random_uuid(),'${quote}','${item}','Monthly',2,14000);`)
    pg.db(`CREATE TABLE remote_instances(id uuid,site_id uuid,user_id uuid,is_archived boolean);
      CREATE TABLE instance_logs(id uuid,site_id uuid,instance_id uuid,user_id uuid,created_at timestamptz,log_type text,trusted_user_action boolean,details jsonb);
      CREATE SCHEMA screen_turn_private;
      CREATE FUNCTION screen_turn_private.require_native_head(uuid,uuid,timestamptz,boolean) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RAISE insufficient_privilege; END $$;`)
    pg.db(migration('20261207010300_employee_detail.sql').split('CREATE FUNCTION public.attendance_employee_punches')[0]+'COMMIT;')
    for(const name of ['20261123233000_workspace_screen_scope','20261227120000_sales_contracts','20261227120100_sales_contract_assistant',
      '20261227141000_contract_author','20261227150000_contract_envelopes',
      '20261227150100_contract_signing','20261227150200_contract_activation','20261227150300_contract_workspace',
      '20261227150400_contract_followups','20261227150500_contract_buyer','20261227150600_contract_checkout',
      '20261227150700_contract_policy','20261227150800_contract_ask_progress','20261227150900_contract_detail',
      '20261227151000_contract_signer_views','20261227151200_contract_templates','20261227151300_contract_template_clauses']) pg.db(migration(name+'.sql'))
    run(`INSERT INTO sales_contract_settings(site_id,collection) VALUES('${site}',true)`)
    pg.db(`INSERT INTO sales_contract_private.gateway(digest) VALUES(sales_contract_private.hash('${key}'))`)
  },30000)
  afterAll(()=>pg.stop())

  test('template revisions pin approved same-site clauses without updating existing templates',()=>{
    const create=(kind:string)=>run(`INSERT INTO sales_contract_library(site_id,kind,title,body) VALUES('${site}','${kind}','Notice','Original') RETURNING id`)
    const clause=create('clause'),template=create('template')
    const link={id:clause,revision:2,title:'Notice',body:'Original',required:true,custom:null}
    const set=(links:object[],rev=1)=>run(`UPDATE sales_contract_library SET clauses=${sql(links)},expected_revision=${rev} WHERE id='${template}'`)
    const change=(id:string,status:string,rev:number)=>run(`UPDATE sales_contract_library SET status='${status}',expected_revision=${rev} WHERE id='${id}'`)
    expect(()=>set([{...link,revision:1}])).toThrow()
    change(clause,'approved',1)
    expect(()=>set([{...link,body:'Substituted'}])).toThrow()
    expect(()=>set([link,link])).toThrow()
    expect(()=>set([{...link,id:create('template')}])).toThrow()
    const other=run(`INSERT INTO sales_contract_library(site_id,kind,title,body) VALUES('${ids.otherSite}','clause','Notice','Original') RETURNING id`,foreign)
    run(`UPDATE sales_contract_library SET status='approved',expected_revision=1 WHERE id='${other}'`,foreign)
    expect(()=>set([{...link,id:other}])).toThrow()
    set([link])
    expect(()=>run(`UPDATE sales_contract_library SET clauses='[]',status='approved',expected_revision=2 WHERE id='${template}'`)).toThrow()
    change(template,'approved',2)
    change(clause,'draft',2)
    run(`UPDATE sales_contract_library SET body='Changed',expected_revision=3 WHERE id='${clause}'`)
    change(clause,'approved',4)
    const lookup=`SELECT clauses FROM sales_contract_library WHERE id='${template}' AND clauses @> ${sql([{id:clause}])}`
    expect(JSON.parse(run(lookup))).toEqual([link])
    expect(run(lookup,foreign)).toBe('')
    expect(run(`INSERT INTO sales_contract_library(site_id,kind,title,body,clauses)
      VALUES('${site}','template','Copy','Text',${sql([link])}) RETURNING clauses->0->>'revision'`)).toBe('2')
    expect(()=>set([{...link,revision:5,body:'Changed'}],3)).toThrow()
    change(template,'draft',3)
    set([{...link,custom:'Local version',required:false}],4)
    set([{...link,revision:5,body:'Changed'}],5)
    expect(JSON.parse(run(lookup))[0].revision).toBe(5)
    expect(JSON.parse(run(`SELECT clauses FROM sales_contract_library_versions WHERE item_id='${template}' AND revision=3`))).toEqual([link])
    expect(run(`SELECT clauses->0->>'custom' FROM sales_contract_library_versions WHERE item_id='${template}' AND revision=5`)).toBe('Local version')
    set([],6)
    expect(run(lookup)).toBe('')
  })

  test('template history is immutable and screen-scoped, with anonymous signing positions only',()=>{
    const slots=initialParties(['Buyer']).map(({role,fields})=>({role,fields}))
    const id=run(`INSERT INTO sales_contract_library(site_id,kind,title,body,signing_layout)
      VALUES('${site}','template','Template','Test',${sql(slots)}) RETURNING id`)
    const history=`SELECT revision FROM sales_contract_library_versions WHERE item_id='${id}' ORDER BY revision`
    expect(()=>run(`UPDATE sales_contract_library SET signing_layout=${sql([{...slots[0],email:'buyer@example.test'}])},expected_revision=1 WHERE id='${id}'`)).toThrow()
    expect(()=>run(`UPDATE sales_contract_library SET signing_layout='[]',status='approved',expected_revision=1 WHERE id='${id}'`)).toThrow()
    run(`UPDATE sales_contract_library SET status='approved',expected_revision=1 WHERE id='${id}'`)
    expect(run(history)).toBe('1\n2')
    expect(run(history,foreign)).toBe('')
    expect(()=>run(`DELETE FROM sales_contract_library_versions WHERE item_id='${id}'`)).toThrow()
    pg.db(`UPDATE site_members SET blocked_screens='{contractTemplates}' WHERE user_id='${ids.admin}'`)
    try {
      expect(run(history,ids.admin)).toBe('')
      expect(run(`SELECT id FROM sales_contract_library WHERE id='${id}'`,ids.admin)).toBe('')
      expect(run(`SELECT sales_contract_access('${site}')`,ids.admin)).toBe('t')
    } finally {pg.db(`UPDATE site_members SET blocked_screens='{}' WHERE user_id='${ids.admin}'`)}
  })

  test('paper format belongs to the approved template and follows new revisions and duplicates',()=>{
    const template=run(`INSERT INTO sales_contract_library(site_id,kind,title,body,paper_size)
      VALUES('${site}','template','Services','Scope','Letter') RETURNING id`)
    expect(()=>run(`UPDATE sales_contract_library SET status='approved',paper_size='A4',expected_revision=1 WHERE id='${template}'`)).toThrow()
    expect(run(`UPDATE sales_contract_library SET status='approved',expected_revision=1 WHERE id='${template}' RETURNING paper_size`)).toBe('Letter')
    const id=run(`INSERT INTO sales_contracts(site_id,title,body,lead_id,status,paper_size)
      VALUES('${site}','Test','Scope','${lead}','draft','Letter') RETURNING id`)
    expect(()=>run(`UPDATE sales_contracts SET paper_size='Poster',expected_revision=1 WHERE id='${id}'`)).toThrow()
    run(`UPDATE sales_contracts SET paper_size='Legal',expected_revision=1 WHERE id='${id}'`)
    expect(run(`SELECT snapshot->>'paper_size' FROM sales_contract_versions WHERE contract_id='${id}' ORDER BY revision`)).toBe('Letter\nLegal')
    const duplicate=run(`SELECT contract_followup('${site}','${id}',2,'duplicate')`)
    expect(run(`SELECT paper_size FROM sales_contracts WHERE id='${duplicate}'`)).toBe('Legal')
    expect(JSON.parse(run(`SELECT contract_recipient_directory('','${site}','${id}',2)`)).leads[0].id).toBe(lead)
  })

  test('recipient contacts use the authorized revision, exact mailbox, workspace and supplier permission',()=>{
    const {id}=send()
    pg.db(`INSERT INTO companies VALUES('${uuid(82)}','Studio');
      INSERT INTO suppliers VALUES('${uuid(83)}','${site}','Partner','approved','${uuid(82)}');
      INSERT INTO supplier_contacts VALUES(gen_random_uuid(),'${site}','${uuid(83)}','Partner rep','DIRECTOR@example.test','123','Director',true),
        (gen_random_uuid(),'${site}','${uuid(83)}','Director','unrelated@example.test','456','Director',false);
      INSERT INTO leads(id,site_id,name,email,personal_email) VALUES('${uuid(84)}','${site}','Manager',null,'Director@example.test'),
        ('${uuid(85)}','${ids.otherSite}','Other workspace','director@example.test',null)`)
    pg.db(`INSERT INTO attendance_employees VALUES
      ('${site}','${uuid(86)}','${owner}','Verified buyer',true,'active',null,'Manager','Sales','A1'),
      ('${site}','${uuid(87)}',null,'Director',true,'pending',null,'Director','Sales','A2'),
      ('${ids.otherSite}','${uuid(88)}','${owner}','Other site',true,'active',null,'Admin','IT','B1');
      INSERT INTO attendance_private.invites VALUES ('${site}','${uuid(87)}','DIRECTOR@example.test')`)
    const sql=`SELECT contract_recipient_profiles('${key}','${site}','${id}',2)`
    const data=JSON.parse(run(sql))
    expect(data.employees).toMatchObject([{position:1,employee_number:'A1',job_title:'Manager'},{position:2,employee_number:'A2'}])
    expect(data.employees[0]).not.toHaveProperty('user_id')
    expect(data.leads.map((l:{name:string})=>l.name)).toEqual(['Buyer','Manager'])
    expect(data.suppliers).toMatchObject([{name:'Partner',contact:'Partner rep',company:{name:'Studio'}}])
    expect(data.envelope.parties[0]).not.toHaveProperty('answers')
    expect(()=>run(sql,foreign)).toThrow()
    expect(()=>run(sql.replace(key,'wrong'))).toThrow()
    expect(()=>run(sql.replace(',2)',',1)'))).toThrow()
    pg.db(`UPDATE site_members SET blocked_screens='{suppliers,organizationChart}' WHERE user_id='${ids.admin}'`)
    try {expect(JSON.parse(run(sql,ids.admin))).toMatchObject({suppliers:[],employees:[]})}
    finally {pg.db(`UPDATE site_members SET blocked_screens='{}' WHERE user_id='${ids.admin}'`)}
  })

  test('only accepted signature fields on the current live revision can enter a preview',()=>{
    const {id,envelope}=send()
    const query=`SELECT contract_signature_preview('${key}','${site}','${id}',2)`
    expect(run(query)).toBe('')
    expect(()=>run(query,foreign)).toThrow()
    expect(()=>run(query.replace(key,'wrong'))).toThrow()
    pg.db(`UPDATE sales_contract_private.parties SET fields='[{"type":"text"},{"type":"signature"}]' WHERE envelope='${envelope}' AND position=1`)
    receive(verify(claim(envelope).token),'accept',{digest,consent:true,answers:['Private text','Signed by buyer']})
    const preview=JSON.parse(run(query))
    expect(preview.parties).toMatchObject([{position:1,fields:[{type:'signature'}],answers:['Signed by buyer']}])
    expect(JSON.stringify(preview)).not.toContain('Private text')
    expect(run(query.replace(',2)',',1)'))).toBe('')
    run(`SELECT contract_management('${key}','${site}','${id}',2,'void')`)
    expect(run(query)).toBe('')
  })

  test('approval before signature, byte-exact reviewed and completed PDFs, and no NDA billing',async()=>{
    const id=run(`INSERT INTO sales_contracts(site_id,title,body,recipients,lead_id,status)
      VALUES ('${site}','NDA','Private text',ARRAY['Reviewer','Buyer'],'${lead}','draft') RETURNING id`)
    run(`UPDATE sales_contracts SET status='review',expected_revision=1 WHERE id='${id}'`)
    const source=JSON.parse(run(`SELECT to_jsonb(c) FROM sales_contracts c WHERE id='${id}'`))
    const parties=initialParties(source.recipients).map(p=>({...p,email:`${p.name}@example.test`}))
    parties[0].role='approver';parties[0].fields=[]
    const input={id,revision:2,parties,plan:defaultPlan,ordered:false,days:10,original:null}
    const rendered=await renderAgreement({...source,customer:'Buyer'},input)
    const envelope=run(`SELECT contract_freeze('${key}','${site}','${id}',2,${sql({...input,...rendered,consent})})`)
    const first=claim(envelope)
    expect(first.to).toBe('reviewer@example.test')
    expect(dispatch('claim',envelope,{token:'x'.repeat(32)})).toBeNull()
    const reviewer=verify(first.token)
    receive(reviewer,'accept',{digest:rendered.digest,answers:[],consent:true})
    const sig=verify(claim(envelope).token)
    const presented=receive(sig,'read')
    expect(Buffer.from(presented.document,'base64')).toEqual(Buffer.from(rendered.document,'base64'))
    expect(presented).not.toHaveProperty('email')
    receive(sig,'accept',{digest:rendered.digest,answers:['Buyer'],consent:true})
    const archive=dispatch('finalize',envelope)
    const final=await renderFinal(archive)
    dispatch('archive',envelope,{digest:rendered.digest,file:final})
    const bytes=Buffer.from(receive(sig,'download'),'base64')
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(rendered.pages+1)
    expect(pg.db(`SELECT count(*) FROM sales_contract_private.effects WHERE envelope='${envelope}'`)).toBe('0')
    expect(()=>guest(`contract_payment_links('${key}','${sig}')`)).toThrow()
  })

  test('ordered signatures, archive, payer-only access and replay-safe exact invoices',()=>{
    const {id,envelope,manage,bill,freeze}=send(quote)
    expect(()=>run(freeze)).toThrow()
    expect(()=>run(`UPDATE sales_contracts SET expected_revision=2,status='draft' WHERE id='${id}'`)).toThrow()
    const first=claim(envelope)
    expect(first.to).toBe('buyer@example.test')
    expect(dispatch('claim',envelope,{token:'b'.repeat(32)})).toBeNull()
    expect(()=>receive(first.token,'read')).toThrow()
    const buyer=verify(first.token)
    expect(()=>receive(buyer,'accept',{digest,consent:false,answers:['Buyer']})).toThrow()
    expect(accept(buyer).state).toBe('waiting')
    expect(()=>bill('activate')).toThrow()
    expect(()=>accept(buyer)).toThrow()
    const director=verify(claim(envelope).token)
    expect(accept(director).state).toBe('signed')
    expect(JSON.parse(run(`SELECT list_sales_contracts('${site}','${id}','signed','updated_at',1)`)).rows[0].progress.signed).toBe(2)
    expect(manage('status').activation).toBe('pending')
    expect(dispatch('finalize',envelope).parties).toHaveLength(2)
    dispatch('archive',envelope,{digest,file:file.toString('base64')})
    expect(dispatch('finalize',envelope)).toBeNull()
    expect(receive(buyer,'download')).toBeTruthy()
    expect(JSON.parse(run('SELECT contract_buyer_copies()',foreign))[0].pdf).toBeNull()
    expect(JSON.parse(run(`SELECT contract_buyer_copies('${envelope}')`,foreign))[0].pdf).toBeTruthy()
    expect(run(`SELECT contract_buyer_copies('${envelope}')`)).toBe('[]')
    const activated=bill('activate')
    expect(activated.invoices.map((i:{due:number})=>i.due).sort()).toEqual([10000,28000])
    expect(bill('activate').invoices).toEqual(activated.invoices)
    expect(pg.db('SELECT count(*) FROM subscriptions')).toBe('1')
    const follow=run(`SELECT contract_followup('${site}','${id}',2,'amendment')`)
    expect(run(`SELECT status||':'||cardinality(recipients) FROM sales_contracts WHERE id='${follow}'`)).toBe('draft:0')
    expect(()=>guest(`contract_payment_links('${key}','${director}')`)).toThrow()
    expect(guest(`contract_payment_links('${key}','${buyer}')`)[0].link).toHaveLength(64)
    expect(JSON.parse(run(`SELECT contract_summary('${site}','2027-01-01')`)).financial[0].outstanding).toBe(38000)
    run(`UPDATE sales_contract_settings SET collection=false WHERE site_id='${site}'`)
    expect(()=>guest(`contract_payment_links('${key}','${buyer}')`)).toThrow()
    run(`UPDATE sales_contract_settings SET collection=true WHERE site_id='${site}'`)
    expect(()=>pg.db(`INSERT INTO sales(site_id,lead_id,subscription_id,sale_date) SELECT site_id,lead_id,id,end_date::date+1 FROM subscriptions`)).toThrow()
  })
  test('deposit and balance are separate obligations, never the full price twice',()=>{
    const q=uuid(91)
    pg.db(`INSERT INTO quotations VALUES ('${q}','${site}','${lead}',null,'sales','accepted',now()+interval '1 day',50000,50000,0,0,'MXN');
      INSERT INTO quotation_items VALUES(gen_random_uuid(),'${q}',null,'Website',1,50000)`)
    const {envelope,bill}=send(q,40)
    accept(verify(claim(envelope).token));accept(verify(claim(envelope).token))
    dispatch('archive',envelope,{digest,file:file.toString('base64')})
    const deposit=bill('activate').invoices[0]
    expect(deposit.amount).toBe(20000)
    expect(()=>bill('milestone')).toThrow()
    pg.db(`UPDATE sales SET amount_due=0,status='completed' WHERE id='${deposit.id}'`)
    expect(bill('milestone').invoices.map((i:{amount:number})=>i.amount).sort()).toEqual([20000,30000])
    expect(bill('milestone').invoices).toHaveLength(2)
  })
  test('failed codes, direct reads, expired and revoked credentials fail closed',()=>{
    const {envelope,manage}=send()
    const {token}=claim(envelope)
    expect(()=>pg.db('SET ROLE authenticated; SELECT * FROM sales_contract_private.parties')).toThrow()
    expect(()=>guest(`contract_recipient('invalid','${token}','challenge')`)).toThrow()
    receive(token,'challenge',{code:'12345678'})
    const args={code:'00000000',session:'s'.repeat(32)}
    for(let i=0;i<5;i++) expect(receive(token,'verify',args).verified).toBe(false)
    expect(()=>receive(token,'verify',{...args,code:'12345678'})).toThrow()
    expect(manage('void').state).toBe('voided')
    expect(()=>receive(token,'challenge',{code:'12345678'})).toThrow()
    const other=send(); const session=verify(claim(other.envelope).token)
    pg.db(`UPDATE sales_contract_private.envelopes SET expires=now()-interval '1 day' WHERE id='${other.envelope}'`)
    expect(()=>accept(session)).toThrow()
    expect(other.manage('status').state).toBe('expired')
  })
  test('a signature-only cart must match the exact buyer, item, total and quantity',()=>{
    const q=uuid(99)
    pg.db(`INSERT INTO quotations VALUES ('${q}','${site}','${lead}',null,'sales','accepted',now()+interval '1 day',35,35,0,0,'MXN');
      INSERT INTO quotation_items VALUES(gen_random_uuid(),'${q}','${item}','Monthly',1,35)`)
    const cart=(qty:number,total=35)=>`SELECT contract_cart_allowed('${site}','${lead}',${sql([{item,quantity:qty,price:35}])},${total},'MXN',NULL)`
    const {envelope}=send(q,100,false)
    expect(run(cart(1),foreign)).toBe('f')
    accept(verify(claim(envelope).token));accept(verify(claim(envelope).token))
    dispatch('archive',envelope,{digest,file:file.toString('base64')})
    expect(run(cart(1),foreign)).toBe('t')
    expect(run(cart(2),foreign)).toBe('f')
    expect(run(cart(1,34),foreign)).toBe('f')
    expect(run(cart(1),ids.inactive)).toBe('f')
  })
})