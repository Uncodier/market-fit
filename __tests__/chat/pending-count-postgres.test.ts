/** @jest-environment node */
import { actorSql, migration, uuid } from '../security/isolated-postgres'
import { leadActors as a } from '../leads/read-rls-postgres-fixture'
import { installMessageParentFixture } from '../security/message-parent-postgres-fixture'
import { messagesPostgres, messagesPostgresAvailable } from './messages-lock-postgres-sessions'

const baseline = migration('20261130191000_bulk_conversation_moderation.sql')
const change = migration('20261216120001_chat_pending_count.sql')
const count = (site = a.site) => `SELECT public.pending_conversation_count('${site}')`
const feature = (name: string, expression: string) => `CREATE OR REPLACE FUNCTION public.${name}(uuid)
  RETURNS jsonb LANGUAGE plpgsql STABLE AS $$ BEGIN ${expression} END; $$;`
type Plan = { 'Index Name'?: string; 'Index Cond'?: string; 'Actual Loops': number;
  'Shared Hit Blocks': number; Plans?: Plan[] }
const flatten = (node: Plan): Plan[] => [node, ...(node.Plans ?? []).flatMap(flatten)]
// Inspect the actual RETURN expression, not the opaque PL/pgSQL Result node.
const inner = (sql: string, site = a.site) => sql.match(/RETURN \(((?:SELECT count\(\*\)|WITH visible)[\s\S]*?)\);/)![1]
  .replaceAll('p_site_id', `'${site}'::uuid`)

if (process.env.REQUIRE_REAL_POSTGRES === '1' && !messagesPostgresAvailable) throw Error('PostgreSQL binaries required')
;(messagesPostgresAvailable ? describe : describe.skip)('Chat pending count under caller RLS', () => {
  const { db, start, stop } = messagesPostgres()
  const read = (query: string, actor = a.owner) => db(actorSql(query, actor))
  beforeAll(() => {
    start()
    db('CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;')
    installMessageParentFixture(db)
    db(migration('20261126201002_bound_message_parent_lookup.sql'))
    db(`ALTER TABLE public.site_members ADD license_suspended boolean DEFAULT false, ADD blocked_screens text[] DEFAULT '{}';
      ALTER TABLE public.messages ADD role text DEFAULT 'assistant', ADD custom_data jsonb DEFAULT '{}';
      ALTER TABLE public.tasks ADD status text, ADD conversation_id uuid;
      ${feature('read_canvas_features', "RETURN '{}'::jsonb;")}
      ${feature('read_screen_assistant_features', "RETURN '{}'::jsonb;")}`)
    for (const file of ['20260915223000_optimize_conversation_list.sql', '20261123233000_workspace_screen_scope.sql',
      '20261130191000_bulk_conversation_moderation.sql', '20261202120000_protect_unverified_outreach_moderation.sql',
      '20261210012000_canvas_workspace_scope.sql', '20261210023000_canvas_assistant_navigation_scope.sql']) db(migration(file))
    db(`UPDATE public.conversations SET status='pending' WHERE id IN ('${uuid(600)}','${uuid(601)}','${uuid(609)}');
      UPDATE public.conversations SET is_archived=true WHERE id='${uuid(604)}';
      UPDATE public.conversations SET status=NULL WHERE id='${uuid(603)}';
      UPDATE public.messages SET custom_data='{"status":"accepted"}';
      UPDATE public.messages SET role='team_member',custom_data='{"status":"accepted","command_status":"pending"}' WHERE conversation_id='${uuid(602)}';
      UPDATE public.messages SET custom_data='{"status":"accepted","outreach_delivery":{"state":"dispatching"}}' WHERE conversation_id='${uuid(607)}';
      INSERT INTO public.messages(id,conversation_id,custom_data) SELECT gen_random_uuid(),id,'{"status":"pending"}' FROM public.conversations WHERE id='${uuid(603)}';`)
  }, 30_000)
  afterAll(stop)

  it('preserves counts, denials, execute grants and NULL status; optional screen flags are not Chat authorization', () => {
    const actors = [a.owner, a.coOwner, a.collaborator, a.marketing, a.assigned, a.locationRestricted]
    const snapshot = () => actors.map(actor => read(count(), actor))
    const grants = () => db(`SELECT proacl FROM pg_proc WHERE oid IN ('public.pending_conversation_count(uuid)'::regprocedure,
      'public.can_access_conversation_moderation(uuid)'::regprocedure) ORDER BY oid`)
    const verify = () => {
      expect(read(count())).toBe('4') // stored, overlaps, duplicate children and a NULL-status parent
      expect(read(count(), a.assigned)).toBe('3') // visible visitor parent 606 does not grant message visibility
      expect(read(count(), a.locationRestricted)).toBe('0')
      for (const actor of [a.inactive, a.foreign, a.pending, a.disabled]) expect(() => read(count(), actor)).toThrow(/Chat access denied/)
      expect(() => read(count(a.archivedSite), a.archivedOwner)).toThrow(/Chat access denied/)
      expect(() => read(count(a.otherSite), a.owner)).toThrow(/Chat access denied/)
      expect(() => read(count(a.lapsedSite), a.lapsedMember)).toThrow(/Chat access denied/)
      expect(() => db(`SET ROLE authenticated; ${count()}`)).toThrow(/Chat access denied/)
      expect(() => db(`SET ROLE anon; ${count()}`)).toThrow(/permission denied/)
      expect(() => db(`SET ROLE authenticated; SET request.jwt.claims='{"role":"authenticated","sub":"${a.owner}","is_anonymous":true}'; ${count()}`)).toThrow(/Chat access denied/)
      for (const assignment of ["blocked_screens='{chat}'", 'license_suspended=true']) {
        expect(() => db(`BEGIN; UPDATE site_members SET ${assignment} WHERE user_id='${a.assigned}'; ${actorSql(count(), a.assigned)}`)).toThrow(/Chat access denied/)
      }
    }
    verify()
    const before = snapshot(), originalGrants = grants()
    // Fail closed rather than skip an unreviewed workspace gate. The failed
    // transaction must leave both Chat functions untouched.
    const otherWrapper = `CREATE OR REPLACE FUNCTION public.read_workspace_screen_scope(p_site_id uuid)
      RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT NULL::jsonb $$;`
    expect(() => db(`BEGIN; ${otherWrapper} ${change.replace('BEGIN;', '')}`)).toThrow(/Unexpected Chat count/)
    db(change)
    for (const name of ['read_canvas_features', 'read_screen_assistant_features']) db(feature(name, "RAISE EXCEPTION 'unrelated feature read';"))
    expect(snapshot()).toEqual(before)
    expect(grants()).toEqual(originalGrants)
    verify()
  })

  function checkWork(site: string, actor: string, minBaselineProbes: number) {
    const plan = (sql: string) => JSON.parse(read(`EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) ${inner(sql, site)}`, actor))[0].Plan as Plan
    const old = plan(baseline), candidate = plan(change)
    const probes = (p: Plan) => flatten(p).filter(node => node['Index Name'] === 'idx_messages_conversation_moderation')
    expect(read(inner(change, site), actor)).toBe(read(inner(baseline, site), actor))
    expect(probes(old).some(node => node['Actual Loops'] >= minBaselineProbes)).toBe(true)
    expect(probes(candidate)).toMatchObject([{ 'Actual Loops': 1, 'Index Cond': expect.stringContaining('ANY') }])
    expect(candidate['Shared Hit Blocks']).toBeLessThan(old['Shared Hit Blocks'])
  }

  it('bounds message scans even with 12,000 visible parents and sparse proposals', () => {
    db(`INSERT INTO public.conversations(id,site_id,user_id,status) SELECT md5(i::text)::uuid,
      CASE WHEN i<=12000 THEN '${a.site}'::uuid ELSE '${a.otherSite}'::uuid END,'${a.owner}',
      CASE WHEN i%101=0 THEN 'pending' ELSE 'active' END FROM generate_series(1,24000) i;
      INSERT INTO public.messages(id,conversation_id,custom_data) SELECT gen_random_uuid(),md5(i::text)::uuid,
      jsonb_build_object('status', CASE WHEN i%89=0 THEN 'pending' ELSE 'sent' END) FROM generate_series(1,24000) i;
      ANALYZE;`)
    checkWork(a.site, a.owner, 10000)
  }, 30_000)

  it('uses one scoped index scan for both large and small sites with thousands of foreign proposals', () => {
    db(`TRUNCATE public.conversations,public.messages;
      INSERT INTO public.conversations(id,site_id,user_id,status) SELECT md5(i::text)::uuid,
      CASE WHEN i<=7008 THEN '${a.site}'::uuid WHEN i<=7410 THEN '${a.otherSite}'::uuid ELSE md5((i%17)::text)::uuid END,
      CASE WHEN i BETWEEN 7009 AND 7410 THEN '${a.foreign}' ELSE '${a.owner}' END::uuid,
      CASE WHEN i<=2049 OR i>=12000 AND i<13652 THEN 'pending' ELSE 'active' END FROM generate_series(1,21811) i;
      INSERT INTO public.messages(id,conversation_id,custom_data) SELECT gen_random_uuid(),id,
      jsonb_build_object('status', CASE WHEN k=1 AND (status='pending' OR id::text LIKE '00%') THEN 'accepted' ELSE 'sent' END)
      FROM public.conversations CROSS JOIN generate_series(1,2) k; ANALYZE;`)
    checkWork(a.site, a.owner, 4959)
    checkWork(a.otherSite, a.foreign, 402)
  }, 30_000)
})