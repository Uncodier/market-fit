/** @jest-environment node */
import { captureSql, messagesPostgres, messagesPostgresAvailable } from './messages-lock-postgres-sessions'
import { exactSummary, foreignSite, site, uuid } from './messages-lock-postgres-fixture'
import { asActor, conversation, count, installBulkFixture, message, moderate } from './bulk-moderation-postgres-fixture'

const suite = messagesPostgresAvailable ? describe : describe.skip
suite('site-wide moderation in disposable PostgreSQL', () => {
  const pg = messagesPostgres()
  const { db } = pg
  beforeAll(() => { pg.start(); installBulkFixture(db) }, 30000)
  beforeEach(() => db('TRUNCATE public.messages, public.conversations, public.fixture_message_statements'))
  afterEach(() => pg.closeClients())
  afterAll(() => pg.stop(), 30000)

  it('enforces screen and mutation permissions even when called directly, before changing any rows', () => {
    db(conversation(10) + message(100, 10, 'pending'))
    for (const sql of [moderate('accept'), moderate('reject'), count()]) {
      expect(() => db(`SET fixture.block_chat='yes'; ${sql}`)).toThrow(/42501/)
    }
    for (const [action, capability] of [['accept', 'update'], ['reject', 'delete']]) {
      expect(() => db(`SET fixture.denied_capability='${capability}'; ${moderate(action)}`)).toThrow(/42501/)
    }
    expect(() => db(moderate('accept', undefined, foreignSite))).toThrow(/42501/)
    expect(() => db(asActor(`SELECT public.pending_conversation_count('${foreignSite}')`))).toThrow(/42501/)
    expect(() => db(`SET ROLE anon; SELECT public.moderate_pending_conversations('${site}','reject',NULL)`)).toThrow(/permission denied/)
    expect(() => db(moderate('unknown'))).toThrow()
    expect(db(`SELECT custom_data->>'status' FROM messages`)).toBe('pending')
  })

  it('counts visible conversations, not messages, and includes stored pending without a proposal', () => {
    db([
      conversation(10), message(100, 10, 'pending'), message(101, 10, 'accepted'),
      conversation(11, { status: 'pending' }),
      conversation(12, { status: 'closed' }), message(102, 12, 'accepted'),
      conversation(13), message(103, 13, 'pending', { role: 'team_member', metadata: { command_status: 'pending' } }),
      message(104, 13, 'accepted', { role: 'team_member', metadata: { dispatch_owner: 'chat_intervention' } }),
      conversation(14, { hidden: true, status: 'pending' }), message(105, 14, 'pending'),
      conversation(15), message(106, 15, 'pending', { hidden: true }),
      conversation(16, { archived: true, status: 'pending' }), message(107, 16, 'pending'),
      conversation(17, { siteId: foreignSite, status: 'pending' }), message(108, 17, 'pending'),
      conversation(18), message(109, 18, 'delivered'),
    ].join('\n'))
    expect(db(count())).toBe('3')
    expect(() => db(`SET ROLE anon; SELECT public.pending_conversation_count('${site}')`)).toThrow(/permission denied/)
  })

  it('accepts only eligible visible proposals; reject includes accepted and only cleans up truly empty affected parents', () => {
    db([
      conversation(10, { status: 'closed' }), message(100, 10, 'pending', { metadata: { tag: 'keep' } }),
      message(101, 10, 'pending', { role: 'team_member', metadata: { command_status: 'sent' } }),
      message(102, 10, 'accepted', { role: 'team_member', metadata: { dispatch_owner: 'chat_intervention' } }),
      conversation(11), message(103, 11, 'accepted'),
      conversation(12, { status: 'pending' }), // unrelated empty parent
      conversation(13, { hidden: true }), message(104, 13, 'pending'),
      conversation(14, { siteId: foreignSite }), message(105, 14, 'pending'),
      conversation(15, { archived: true }), message(106, 15, 'pending'),
      conversation(16, { status: 'closed' }), message(107, 16, 'pending', { hidden: true }), message(108, 16, 'accepted'),
      conversation(17), message(109, 17, 'pending', { role: 'team_member', metadata: { command_status: null } }),
      message(110, 17, 'sent'),
    ].join('\n'))
    expect(JSON.parse(db(moderate('accept')))).toEqual({ updatedCount: 2 })
    expect(JSON.parse(db(`SELECT custom_data FROM messages WHERE id='${uuid(100)}'`))).toEqual({ tag: 'keep', status: 'accepted' })
    expect(db(`SELECT status FROM conversations WHERE id='${uuid(10)}'`)).toBe('active')
    expect(db(`SELECT custom_data->>'status' FROM messages WHERE id='${uuid(101)}'`)).toBe('pending')
    expect(JSON.parse(db(moderate('accept')))).toEqual({ updatedCount: 0 })
    expect(JSON.parse(db(moderate('reject', 11)))).toEqual({ deletedMessages: 4, deletedConversations: 1, selectedConversationDeleted: true })
    expect(db(`SELECT id FROM messages ORDER BY id`).split('\n')).toEqual([101,102,104,105,106,107,110].map(uuid))
    expect(db(`SELECT id FROM conversations ORDER BY id`).split('\n')).toEqual([10,12,13,14,15,16,17].map(uuid))
    expect(db(exactStatus(12))).toBe('pending')
    expect(db(exactStatus(16))).toBe('active')
    expect(exactSummary(db)).toBe('t')
    expect(JSON.parse(db(moderate('reject', 11)))).toEqual({ deletedMessages: 0, deletedConversations: 0, selectedConversationDeleted: false })
  })

  it('leaves unverified outreach evidence and its parent untouched even in mixed conversations', () => {
    const claim = { outreach_delivery: { state: 'dispatching', attempt_id: 'attempt' }, outreach_deferred_reason: 'delivery_uncertain' }
    db(conversation(10) + message(101, 10, 'accepted', { metadata: claim }) + conversation(11) + message(102, 11, 'unverified', { metadata: claim }))
    expect(db(count())).toBe('0')
    const snapshot = `SELECT custom_data FROM messages WHERE id IN ('${uuid(101)}','${uuid(102)}') ORDER BY id`
    const before = db(snapshot)
    db(message(103, 10, 'pending'))
    expect(JSON.parse(db(moderate('accept')))).toEqual({ updatedCount: 1 })
    expect(JSON.parse(db(moderate('reject', 10)))).toEqual({ deletedMessages: 1, deletedConversations: 0, selectedConversationDeleted: false })
    expect(db(snapshot)).toBe(before)
    expect(db(count())).toBe('0')
  })

  it('handles more than 1000 conversations in one RPC per action with scalar results and set-wise message writes', () => {
    db(`WITH parents AS (INSERT INTO conversations(id,site_id) SELECT gen_random_uuid(),'${site}'
      FROM generate_series(1,1251) RETURNING id) INSERT INTO messages(id,conversation_id,content,role,created_at,custom_data)
      SELECT gen_random_uuid(),id,'body','assistant',now(),'{"status":"pending"}' FROM parents CROSS JOIN generate_series(1,2);`)
    expect(db(count())).toBe('1251')
    const selected = db('SELECT id FROM conversations ORDER BY id DESC LIMIT 1')
    expect(JSON.parse(db(moderate('accept')))).toEqual({ updatedCount: 2502 })
    expect(db("SELECT count(*) FROM messages WHERE custom_data->>'status'='accepted'")).toBe('2502')
    expect(db("SELECT count(*) FROM fixture_message_statements WHERE kind='UPDATE'")).toBe('1')
    expect(db(count())).toBe('1251') // approved but not yet delivered
    const result = db(asActor(`SELECT public.moderate_pending_conversations('${site}','reject','${selected}')`))
    expect(JSON.parse(result)).toEqual({ deletedMessages: 2502, deletedConversations: 1251, selectedConversationDeleted: true })
    expect(db("SELECT count(*) FROM fixture_message_statements WHERE kind='DELETE'")).toBe('1')
    expect(db('SELECT count(*) FROM conversations')).toBe('0')
    expect(db(count())).toBe('0')
  })

  it('rolls back message changes if a later parent mutation fails', () => {
    db(conversation(10, { status: 'closed' }) + message(100, 10, 'pending'))
    db(`ALTER TABLE public.conversations ADD CONSTRAINT block_activation CHECK (status <> 'active');`)
    try {
      expect(() => db(moderate('accept'))).toThrow(/block_activation/)
      expect(db(`SELECT custom_data->>'status' FROM messages WHERE id='${uuid(100)}'`)).toBe('pending')
    } finally { db('ALTER TABLE public.conversations DROP CONSTRAINT block_activation') }
  })

  it('keeps a direct reply committed while reject is waiting on the parent lock', async () => {
    db(conversation(10) + message(100, 10, 'pending'))
    const [sender, moderator] = await Promise.all([pg.open(), pg.open()])
    await sender.execute('BEGIN; ' + asActor(message(101, 10, 'sent', { role: 'team_member' })))
    const outcome = captureSql(moderator.execute(moderate('reject', 10)))
    await pg.waitOn(moderator.pid, sender.pid, 'row')
    await sender.execute('COMMIT')
    const result = await outcome
    expect(result.error).toBe('')
    expect(JSON.parse(result.output)).toEqual({ deletedMessages: 1, deletedConversations: 0, selectedConversationDeleted: false })
    expect(db('SELECT id FROM messages')).toBe(uuid(101))
    expect(exactSummary(db)).toBe('t')
  }, 15000)

  it.each(['accept', 'reject'])('bulk %s rechecks manual ownership on the actual write', async action => {
    db(conversation(10, { status: 'closed' }) + message(100, 10, 'pending', { role: 'team_member' }))
    const [dispatcher, moderator] = await Promise.all([pg.open(), pg.open()])
    await dispatcher.execute(`BEGIN; SELECT id FROM conversations WHERE id='${uuid(10)}' FOR UPDATE`)
    const outcome = captureSql(moderator.execute(moderate(action, 10)))
    await pg.waitOn(moderator.pid, dispatcher.pid, 'row')
    await dispatcher.execute(`UPDATE messages SET custom_data=custom_data || '{"dispatch_owner":"chat_intervention"}'::jsonb
      WHERE id='${uuid(100)}'; COMMIT`)
    const result = await outcome
    expect(result.error).toBe('')
    expect(JSON.parse(result.output)).toEqual(action === 'accept' ? { updatedCount: 0 }
      : { deletedMessages: 0, deletedConversations: 0, selectedConversationDeleted: false })
    expect(db(exactStatus(10))).toBe('closed')
    expect(db('SELECT custom_data->>\'status\' FROM messages')).toBe('pending')
  }, 15000)
})

function exactStatus(id: number) { return `SELECT status FROM conversations WHERE id='${uuid(id)}'` }
