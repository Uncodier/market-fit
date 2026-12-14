/** @jest-environment node */
import { migration } from '../../security/isolated-postgres'
import { canvasDatabase, postgresAvailable } from './fixture'

const pg = canvasDatabase()
const constraint = 'instance_logs_generic_node_checked_check'
const validated = `SELECT convalidated FROM pg_constraint
  WHERE conrelid='public.instance_logs'::regclass AND conname='${constraint}'`

;(postgresAvailable ? describe : describe.skip)('screen node check on instance_logs', () => {
  beforeAll(() => {
    pg.start()
    pg.setup()
    pg.db(`CREATE TABLE remote_instances(id uuid PRIMARY KEY);
      CREATE TABLE instance_nodes(id uuid PRIMARY KEY,type text,updated_at timestamptz);
      CREATE TABLE instance_logs(log_type text,trusted_user_action boolean,details jsonb);
      INSERT INTO instance_logs(log_type) VALUES ('historical');`)
  }, 30000)
  afterAll(async () => { try { await pg.closeClients() } finally { pg.stop() } })

  it('enforces new writes at install and validates history alongside an open writer', async () => {
    pg.db(migration('20261210013000_screen_assistant_admission.sql'))
    expect(pg.db(validated)).toBe('f')
    expect(pg.db(`SELECT generic_node_checked IS NULL FROM instance_logs WHERE log_type='historical'`)).toBe('t')
    expect(() => pg.db(`INSERT INTO instance_logs(generic_node_checked) VALUES (false)`)).toThrow(constraint)

    const writer = await pg.open()
    await writer.execute(`BEGIN; INSERT INTO instance_logs(generic_node_checked) VALUES (true),(NULL)`)
    try {
      pg.db(migration('20261211010000_screen_node_check_validation.sql'))
      expect(pg.db(validated)).toBe('t')
    } finally {
      await writer.execute('COMMIT')
    }
  }, 15000)
})