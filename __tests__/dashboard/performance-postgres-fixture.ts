import { migration, uuid } from '../security/isolated-postgres'

export const performanceMigration = migration('20261130190000_aggregate_performance_report.sql')
export const id = { site: uuid(1), other: uuid(2), segment: uuid(3), otherSegment: uuid(4) }
export const zero = { leadsCreated: 0, conversations: 0, engagement: 0, tasks: 0, meetings: 0, sales: 0, contacted: 0 }
export type Totals = typeof zero
export type PerformanceReport = {
  current: Totals
  previous: Totals
  chartData: (Omit<Totals, 'contacted'> & { date: string })[]
}
export const day = (date: string, values: Partial<Omit<Totals, 'contacted'>> = {}) => ({
  date, leadsCreated: 0, conversations: 0, engagement: 0, tasks: 0, meetings: 0, sales: 0, ...values,
})
export const reportSql = (start: string, end: string, segment?: string, site = id.site) =>
  `SELECT public.read_performance_report('${site}', '${start}', '${end}'${segment ? `, '${segment}'` : ''})`

// Minimal verified column types, not a full Supabase bootstrap. In particular,
// messages deliberately has no site_id and invalid cross-site FKs are possible.
export function installPerformanceFixture(db: (sql: string) => string) {
  db(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    CREATE TABLE public.leads(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid,
      segment_id uuid, created_at timestamptz);
    CREATE TABLE public.conversations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid,
      lead_id uuid REFERENCES public.leads, created_at timestamptz);
    CREATE TABLE public.messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      conversation_id uuid REFERENCES public.conversations, created_at timestamptz, role text);
    CREATE TABLE public.tasks(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid,
      lead_id uuid REFERENCES public.leads, created_at timestamptz, scheduled_date timestamptz, type text, stage text);
    CREATE TABLE public.sales(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid,
      segment_id uuid, created_at timestamptz, status text);
    CREATE INDEX ON public.leads(site_id, created_at);
    CREATE INDEX ON public.conversations(lead_id);
    CREATE INDEX ON public.messages(conversation_id, created_at);
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO service_role, authenticated;
    ${['leads', 'conversations', 'messages', 'tasks', 'sales'].map(table =>
      `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
       CREATE POLICY fixture_deny ON public.${table} FOR SELECT TO authenticated USING (false);`).join('\n')}`)
  db(performanceMigration)
}

// One full row of each metric per instant. Counts are independent of status;
// each message belongs to a different lead unless a test explicitly duplicates it.
export function insertInstants(db: (sql: string) => string, instants: string[], segment = id.segment, site = id.site) {
  db(`WITH instants AS (SELECT unnest(ARRAY[${instants.map(t => `'${t}'::timestamptz`).join(',')}]) AS at),
    leads AS (INSERT INTO public.leads(site_id,segment_id,created_at)
      SELECT '${site}','${segment}',at FROM instants RETURNING *),
    conversations AS (INSERT INTO public.conversations(site_id,lead_id,created_at)
      SELECT site_id,id,created_at FROM leads RETURNING *),
    messages AS (INSERT INTO public.messages(conversation_id,created_at,role)
      SELECT id,created_at,'user' FROM conversations),
    tasks AS (INSERT INTO public.tasks(site_id,lead_id,created_at,scheduled_date,type)
      SELECT site_id,id,created_at,created_at,'meeting' FROM leads)
    INSERT INTO public.sales(site_id,segment_id,created_at,status)
      SELECT site_id,segment_id,created_at,'cancelled' FROM leads;`)
}