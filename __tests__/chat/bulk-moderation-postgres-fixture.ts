import { installMessagesFixture, messagesLockMigration, site, foreignSite, uuid, writer } from './messages-lock-postgres-fixture'
import { migration } from '../security/isolated-postgres'

export const moderationMigration = '20261130191000_bulk_conversation_moderation.sql'
const actor = uuid(900)

// Reuse the real message-count/preview triggers and parent locking migration.
// Restrictive policies simulate a site user who cannot see one location or
// certain messages, independently of the conversation's visibility.
export function installBulkFixture(db: (sql: string) => string) {
  installMessagesFixture(db)
  db(messagesLockMigration)
  db(`CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT NULLIF(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE TABLE public.sites(id uuid PRIMARY KEY);
    INSERT INTO public.sites VALUES ('${site}'), ('${foreignSite}');
    GRANT SELECT ON public.sites TO authenticated;
    ALTER TABLE public.sites ENABLE ROW LEVEL SECURITY;
    CREATE POLICY readable_site ON public.sites TO authenticated USING (id = '${site}');
    CREATE FUNCTION public.read_workspace_screen_scope(p_site_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
      BEGIN
        IF auth.uid() IS NULL OR NOT EXISTS (SELECT FROM public.sites s WHERE s.id=p_site_id) THEN
          RETURN NULL;
        END IF;
        RETURN jsonb_build_object('actor_id',auth.uid(),'site_id',p_site_id,'role','collaborator',
          'blocked_screens',CASE WHEN current_setting('fixture.block_chat',true)='yes'
            THEN '["chat"]'::jsonb ELSE '[]'::jsonb END,'location_restricted',true);
      END $$;
    CREATE FUNCTION public.user_can(uuid,text) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT $1 = '${site}'::uuid AND $2 IS DISTINCT FROM current_setting('fixture.denied_capability',true) $$;
    ALTER TABLE public.conversations ADD status text DEFAULT 'active', ADD is_archived boolean DEFAULT false;
    ALTER TABLE public.messages ADD updated_at timestamptz;
    CREATE INDEX fixture_message_parent ON public.messages(conversation_id,created_at DESC,id DESC);
    GRANT DELETE ON public.conversations TO authenticated;
    CREATE POLICY hidden_location ON public.conversations AS RESTRICTIVE TO authenticated USING (location_id IS NULL);
    CREATE POLICY hidden_message ON public.messages AS RESTRICTIVE TO authenticated USING (content <> 'rls-hidden');
    CREATE TABLE public.fixture_message_statements(kind text);
    CREATE FUNCTION public.fixture_log_statement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
      BEGIN
        IF EXISTS (SELECT FROM changed_rows) THEN INSERT INTO public.fixture_message_statements VALUES (TG_OP); END IF;
        RETURN NULL;
      END; $$;
    CREATE TRIGGER fixture_log_updates AFTER UPDATE ON public.messages REFERENCING OLD TABLE AS changed_rows
      FOR EACH STATEMENT EXECUTE FUNCTION public.fixture_log_statement();
    CREATE TRIGGER fixture_log_deletes AFTER DELETE ON public.messages REFERENCING OLD TABLE AS changed_rows
      FOR EACH STATEMENT EXECUTE FUNCTION public.fixture_log_statement();`)
  db(migration(moderationMigration))
  db(migration('20261202120000_protect_unverified_outreach_moderation.sql'))
}

export const asActor = (query: string) => writer(`SET request.jwt.claim.sub='${actor}'; ${query}`)
export const moderate = (action: string, selected?: number, siteId = site) => asActor(
  `SELECT public.moderate_pending_conversations('${siteId}', '${action}', ${selected ? `'${uuid(selected)}'` : 'NULL'})`)
export const count = () => asActor(`SELECT public.pending_conversation_count('${site}')`)
export const conversation = (id: number, fields: { siteId?: string; archived?: boolean; hidden?: boolean; status?: string } = {}) =>
  `INSERT INTO public.conversations(id,site_id,status,is_archived,location_id) VALUES
   ('${uuid(id)}','${fields.siteId ?? site}','${fields.status ?? 'active'}',${fields.archived ?? false},${fields.hidden ? `'${uuid(999)}'` : 'NULL'});`
export const message = (id: number, parent: number, status: string, options: {
  role?: string; metadata?: Record<string, unknown>; hidden?: boolean
} = {}) => `INSERT INTO public.messages(id, conversation_id, role, content, created_at, custom_data) VALUES
   ('${uuid(id)}','${uuid(parent)}','${options.role ?? 'assistant'}','${options.hidden ? 'rls-hidden' : 'body'}',now(),
   '${JSON.stringify({ status, ...options.metadata })}');`
