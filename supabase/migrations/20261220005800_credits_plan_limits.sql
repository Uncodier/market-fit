BEGIN;
SET LOCAL lock_timeout = '5s';

-- Preserve the installed access predicates, activation locks, grants, suspension
-- order and voice/manual-disable handling. Only the verified direct plan gets
-- five seats, three socials and zero custom channels (web is not a connection).
DO $limits$
DECLARE r record; body text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.site_member_has_effective_license(uuid)', 'WHEN ''engine'' THEN 5', 'WHEN ''credits'' THEN 5 WHEN ''engine'' THEN 5'),
    ('public.get_site_member_license(uuid,uuid)', 'plan_name IN (''engine'',', 'plan_name IN (''credits'',''engine'','),
    ('public.get_site_member_license(uuid,uuid)', 'WHEN ''engine'' THEN 5', 'WHEN ''credits'' THEN 5 WHEN ''engine'' THEN 5'),
    ('public.get_site_licensed_resources(uuid)', 'WHEN ''engine'' THEN 3', 'WHEN ''credits'' THEN 3 WHEN ''engine'' THEN 3'),
    ('public.enforce_settings_license()', 'WHEN ''engine'' THEN 3', 'WHEN ''credits'' THEN 3 WHEN ''engine'' THEN 3'),
    ('public.set_site_agent_channel_enabled(uuid,text,boolean,uuid)', 'WHEN ''engine'' THEN 3', 'WHEN ''credits'' THEN 3 WHEN ''engine'' THEN 3'),
    -- The existing shared overage pool has no bearing on seat capacity. Do not
    -- let a stale monthly projection pass the legacy no-Stripe-subscription arm.
    ('public.get_site_licensed_resources(uuid)', 'CASE WHEN b.stripe_subscription_id IS NULL OR (',
      'CASE WHEN b.plan=''credits'' AND plan_name<>''credits'' THEN 0 WHEN b.stripe_subscription_id IS NULL OR ('),
    ('public.enforce_settings_license()', 'CASE WHEN stripe_subscription_id IS NULL OR (',
      'CASE WHEN plan=''credits'' AND public.effective_site_plan(NEW.site_id)<>''credits'' THEN 0 WHEN stripe_subscription_id IS NULL OR ('),
    ('public.set_site_agent_channel_enabled(uuid,text,boolean,uuid)', 'CASE WHEN stripe_subscription_id IS NULL OR (',
      'CASE WHEN plan=''credits'' AND plan_name<>''credits'' THEN 0 WHEN stripe_subscription_id IS NULL OR (')
  ) AS rules(signature,old_text,new_text) LOOP
    body := pg_get_functiondef(r.signature::regprocedure);
    IF array_length(string_to_array(body,r.old_text),1) IS DISTINCT FROM 2 THEN
      RAISE EXCEPTION 'Review credits licensing prerequisite: %',r.signature;
    END IF;
    EXECUTE replace(body,r.old_text,r.new_text);
  END LOOP;
END;
$limits$;
COMMIT;