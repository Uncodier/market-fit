/** @jest-environment node */
import { ids, installSiteFixture, isolatedPostgres, migration, postgresAvailable, uuid } from '../../security/isolated-postgres'

if (process.env.REQUIRE_REAL_POSTGRES === '1' && !postgresAvailable) throw Error('PostgreSQL binaries required')

;(postgresAvailable ? describe : describe.skip)('Finder lead summary with user-scoped RLS', () => {
  const pg = isolatedPostgres()
  const query = (targets: unknown, site = ids.site) =>
    `SELECT public.finder_lead_summaries('${site}', '${JSON.stringify(targets)}'::jsonb)`
  beforeAll(() => {
    pg.start()
    installSiteFixture(pg.db)
    pg.db(`CREATE TABLE companies(id uuid PRIMARY KEY, name text, website text);
      CREATE TABLE leads(id uuid PRIMARY KEY, site_id uuid, user_id uuid, status text, name text, company_id uuid,
        company jsonb, metadata jsonb);
      ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
      CREATE POLICY visible_leads ON leads FOR SELECT USING (user_id = auth.uid());
      GRANT SELECT ON leads, companies TO authenticated;
      INSERT INTO companies VALUES ('${uuid(90)}','Cafe','https://www.CAFE.example/about');
      INSERT INTO leads VALUES
        ('${uuid(40)}','${ids.site}','${ids.owner}','lost','Ana','${uuid(90)}','{"id":34}', '{"finder":{"person":{"id":42}}}'),
        ('${uuid(41)}','${ids.site}','${ids.owner}','contacted','Max',null,'{"name":"Cafe","domain":"cafe.example"}',null),
        ('${uuid(42)}','${ids.site}','${ids.owner}','qualified','Branch',null,'{"google_place_id":"p1", "name":"Cafe"}',null),
        ('${uuid(43)}','${ids.site}','${ids.owner}','cold','Branch',null,'{"google_place_id":"p2", "name":"Cafe"}',null),
        ('${uuid(44)}','${ids.site}','${ids.owner}','new','Ana',null,'{"name":"Cafe","website":"other.example"}',null),
        ('${uuid(45)}','${ids.site}','${ids.admin}','lost','Hidden',null,'{"name":"Cafe"}',null),
        ('${uuid(46)}','${ids.otherSite}','${ids.owner}','cold','Foreign',null,'{"name":"Cafe"}',null),
        ('${uuid(47)}','${ids.site}','${ids.owner}','cold','Ada',null,'"Studio"','{"finder":{"person":{"person":{"id":"x"}}}}'),
        ('${uuid(48)}','${ids.site}','${ids.owner}','cold','Ada',null,'"Studio"','{"finder":{"person":{"id":"x"}}}');`)
    pg.db(migration('20261223010000_finder_lead_summaries.sql'))
  }, 30000)
  afterAll(pg.stop)

  it('separates a business lead from contacts and excludes other branches, domains, sites and hidden rows', () => {
    const targets = [{ place: 'p1', company: 'cafe', domain: 'cafe.example' }]
    expect(JSON.parse(pg.call(query(targets)))).toEqual([
      { idx: 0, kind: 'business', amount: 1, status: 'qualified', lead: uuid(42) },
      { idx: 0, kind: 'contact', amount: 1, status: 'contacted', lead: uuid(41) },
      { idx: 0, kind: 'contact', amount: 1, status: 'lost', lead: uuid(40) },
    ])
    expect(JSON.parse(pg.call(query(targets), ids.admin))).toEqual([
      { idx: 0, kind: 'contact', amount: 1, status: 'lost', lead: uuid(45) },
    ])
  })

  it('matches provider and linked IDs, prevents conflicting identity matches and groups repeated statuses', () => {
    const rows = JSON.parse(pg.call(query([{ person: '42' }, { person: 'x', company: 'Studio' },
      { person: 'someone-else', name: 'Ada', company: 'Studio' }, { linked: uuid(41) }, { name: ' max ', company: 'Cafe' }])))
    expect(rows.filter((row: { kind: string }) => row.kind === 'person')).toEqual([
      { idx: 0, kind: 'person', amount: 1, status: 'lost', lead: uuid(40) },
      { idx: 1, kind: 'person', amount: 2, status: 'cold', lead: null },
      { idx: 3, kind: 'person', amount: 1, status: 'contacted', lead: uuid(41) },
      { idx: 4, kind: 'person', amount: 1, status: 'contacted', lead: uuid(41) },
    ])
  })

  it('denies anonymous and foreign requests and rejects unbounded pages', () => {
    expect(() => pg.call(query([{}]), ids.owner, 'anon')).toThrow(/permission denied/)
    expect(() => pg.call(query([{}], ids.otherSite))).toThrow(/access denied/)
    expect(() => pg.call(query(Array(101).fill({})))).toThrow(/Invalid Finder page/)
  })
})