import { deriveCanvasBindings } from '@/lib/canvas/binding-manifest'
import { migration } from '../../security/isolated-postgres'
import { canvasDatabase, deployed, ids, literal, site, uuid } from './fixture'
import { applyCanvas, installMediaBase, installMediaGuards, type CanvasPg } from './media-fixture'
import { assets, hash, type SourceAsset } from './binding-scene'

export const json = (value: unknown) => `${literal(JSON.stringify(value))}::jsonb`
export const attester = 'canvas_source_attester', worker = 'canvas_media_worker'
export const asRole = (pg: CanvasPg, role: string, sql: string) => pg.call(sql,ids.owner,role)
export const sourceProof = (a: SourceAsset) => `SELECT public.canvas_attest_source('${ids.owner}','${site}','${a.id}',
  '${a.digest}','${a.mime}',${a.bytes},'${a.object}','${a.generation}')`

function installScreen(pg: CanvasPg) {
  pg.db(`CREATE TABLE remote_instances(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),site_id uuid,user_id uuid,created_by uuid,
      name text,instance_type text,status text,is_archived boolean DEFAULT false,timeout_hours integer);
    ALTER TABLE remote_instances ENABLE ROW LEVEL SECURITY;
    CREATE POLICY fixture_instances ON remote_instances TO authenticated USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
    CREATE TABLE instance_nodes(id uuid PRIMARY KEY,site_id uuid,instance_id uuid,type text,settings jsonb,updated_at timestamptz);
    CREATE TABLE instance_logs(site_id uuid,instance_id uuid,log_type text,trusted_user_action boolean,details jsonb);`)
  pg.db(deployed(migration('20261113160000_instance_ownership_rls.sql'),'CREATE OR REPLACE FUNCTION public.instance_row_access('))
  applyCanvas(pg,'13000_screen_assistant_admission')
}

export const installBindings = (pg: CanvasPg) => applyCanvas(pg,'25000_canvas_html5_bindings')

export function useBindingPg({ beforeUpgrade = false } = {}) {
  const pg = canvasDatabase()
  beforeEach(() => {
    pg.start(); pg.setup(); pg.enable(); installMediaBase(pg); installScreen(pg); installMediaGuards(pg)
    applyCanvas(pg,'23000_canvas_assistant_navigation_scope')
    if (!beforeUpgrade) installBindings(pg)
    pg.db(`REVOKE ALL ON debits FROM PUBLIC,anon,authenticated,service_role;
      REVOKE ALL ON FUNCTION deduct_credits(uuid,numeric,text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
      INSERT INTO canvas_private.media_policies(site_id,payer,model,daily_windows,expires_at)
        VALUES('${site}','platform','fixture-model',2,now()+interval '1 day');`)
    const all = Object.values(assets)
    pg.db(all.map(a => `INSERT INTO assets VALUES('${a.id}','${site}','${ids.owner}','Asset',false,'canvas-sources/${a.key}','${a.mime}',${a.bytes});
      INSERT INTO storage.objects VALUES('${a.object}','canvas-sources','${a.key}',${json({size:a.bytes,mimetype:a.mime})},'${a.generation}','${ids.owner}');`).join('\n'))
    const prepare = all.map(a=>`SELECT public.canvas_source_generation('${site}','${a.id}')`).join(';')
    expect(pg.call(prepare).split('\n').map(row=>JSON.parse(row))).toEqual(all.map(a=>({id:a.object,version:a.generation})))
    const successes = all.map(()=>'t').join('\n')
    expect(asRole(pg,attester,all.map(sourceProof).join(';'))).toBe(successes)
    const verify = all.map(a=>`SELECT public.canvas_verify_source('${site}','${a.id}','${a.object}','${a.generation}')`).join(';')
    expect(pg.call(verify)).toBe(successes)
  },30000)
  afterEach(async () => { try { await pg.closeClients() } finally { pg.stop() } })
  return pg
}

export type Challenge = {html:string; sha256:string; input_hash:string}
export function prepare(pg: CanvasPg, sql: string, source: string, input: object, request?: string, step = 1): Challenge {
  const out = pg.rpc(sql)
  // The challenge fingerprint includes writer provenance. Compare PostgreSQL's
  // canonical jsonb bytes, not JavaScript's object enumeration order.
  const envelope = request ? ['agent',request,step,input] : ['editor',input]
  const digest = pg.db(`SELECT encode(sha256(convert_to((${json(envelope)})::text,'UTF8')),'hex')`)
  expect(out).toEqual({binding_required:{html:source,sha256:hash(source),input_hash:digest}})
  return out.binding_required
}
export function attestSql(key: number, c: Challenge, verdict: unknown, actor = ids.owner, tenant = site) {
  return `SELECT public.canvas_attest_bindings('${actor}','${tenant}','${uuid(key)}','${c.sha256}','${c.input_hash}',${json(verdict)})`
}
export const attest = (pg: CanvasPg,key: number,c: Challenge) =>
  expect(asRole(pg,attester,attestSql(key,c,deriveCanvasBindings(c.html)))).toBe('t')
export function admitCanvasTurn(pg:CanvasPg, canvas:string, version:number, request:string, owner:string) {
  const out = pg.rpc(`SELECT public.admit_screen_turn('${site}',NULL,NULL,'${request}','canvases','${canvas}',${version},false,
    '${hash(request)}','${hash(owner)}','{}'::uuid[],NULL,NULL)`)
  expect(out).toEqual({replayed:false,instance_id:expect.any(String)})
  return out.instance_id as string
}
export const screenWrite = (request:string,key:number,input:object,owner:string,step = 1) => `SELECT public.write_screen_canvas(
  '${site}','${request}',${step},'${uuid(key)}',${json(input)},${literal(owner)})`
export const pin = (canvas: string, v: number, a: SourceAsset) => `SELECT public.canvas_asset_pin('${site}','${canvas}',${v},'${a.id}')`
export const refs = (canvas: string, v: number, layer: string) => `SELECT public.canvas_media_references('${site}','${canvas}',${v},'${layer}')`
export function effects(pg: CanvasPg) {
  const tables = { canvases:'canvases', versions:'canvas_versions', ops:'canvas_operations', usage:'canvas_private.site_usage',
    pins:'canvas_private.canvas_revision_assets', layers:'canvas_private.media_layers', jobs:'canvas_private.media_jobs',
    windows:'canvas_private.media_windows', spend:'canvas_private.media_spend', refs:'canvas_private.media_refs', debits:'debits', screen:'screen_turn_private.effects' }
  return JSON.parse(pg.db(`SELECT jsonb_build_object(${Object.entries(tables).map(([k,t])=>`'${k}',(SELECT count(*) FROM ${t})`).join(',')},
    'history_bytes',(SELECT coalesce(sum(history_bytes),0) FROM canvas_private.site_usage),
    'operation_count',(SELECT coalesce(sum(operation_count),0) FROM canvas_private.site_usage))`))
}
