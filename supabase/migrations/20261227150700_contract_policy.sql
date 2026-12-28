BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE public.sales_contract_settings(
  site_id uuid PRIMARY KEY REFERENCES public.sites(id),
  expiration int NOT NULL DEFAULT 14 CHECK(expiration BETWEEN 1 AND 90),
  ordered boolean NOT NULL DEFAULT true,
  collection boolean NOT NULL DEFAULT false
);
ALTER TABLE public.sales_contract_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sales_contract_settings FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT(site_id,expiration,ordered,collection),UPDATE(site_id,expiration,ordered,collection) ON public.sales_contract_settings TO authenticated;
CREATE POLICY contract_policy_read ON public.sales_contract_settings FOR SELECT TO authenticated USING(public.sales_contract_access(site_id));
CREATE POLICY contract_policy_owner ON public.sales_contract_settings FOR ALL TO authenticated
  USING(public.sales_contract_access(site_id) AND public.current_user_site_role(site_id)='owner')
  WITH CHECK(public.sales_contract_access(site_id) AND public.current_user_site_role(site_id)='owner');

CREATE FUNCTION sales_contract_private.check_policy() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.plan->>'payer' IS NOT NULL AND NOT EXISTS(SELECT FROM public.sales_contract_settings
    WHERE site_id=NEW.site_id AND collection) THEN RAISE insufficient_privilege; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contract_policy_gate BEFORE INSERT OR UPDATE OF applied_at ON sales_contract_private.envelopes
  FOR EACH ROW EXECUTE FUNCTION sales_contract_private.check_policy();
REVOKE ALL ON FUNCTION sales_contract_private.check_policy() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.contract_summary(p_site uuid,p_month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE result jsonb;
BEGIN
  IF public.sales_contract_access(p_site) IS NOT TRUE OR p_month IS NULL OR p_month NOT BETWEEN date '1900-01-01' AND date '9999-11-01'
    OR extract(day FROM p_month)<>1 THEN RAISE insufficient_privilege; END IF;
  WITH relevant AS MATERIALIZED (
    SELECT c.id,c.title,c.renewal,c.terms,e.state,e.plan,e.expires,e.created_at,e.completed_at,e.id envelope
    FROM public.sales_contracts c LEFT JOIN sales_contract_private.envelopes e ON e.contract_id=c.id AND e.revision=c.revision
    WHERE c.site_id=p_site AND sales_contract_private.visible(p_site,c.lead_id,c.deal_id,c.quotation_id,c.subscription_id)
  ), calendar AS (
    SELECT id,title,renewal AS "day",'Renewal notice' kind FROM relevant WHERE renewal>=p_month AND renewal<p_month+interval '1 month'
    UNION ALL SELECT id,title,expires::date,'Invitation expiry' FROM relevant WHERE state IN ('sent','waiting')
      AND expires>=p_month AND expires<p_month+interval '1 month'
  ), amounts AS (
    SELECT s.currency,sum(s.amount) invoiced,sum(s.amount_due) outstanding,sum(s.amount-s.amount_due) settled
    FROM public.sales s WHERE s.site_id=p_site AND s.status IN ('pending','completed') AND EXISTS(
      SELECT FROM relevant r JOIN sales_contract_private.effects f ON f.envelope=r.envelope WHERE r.state='signed'
      AND (f.sale_id=s.id OR (s.subscription_id=f.subscription_id AND s.product_details->>'billing_period_start' BETWEEN f.first_period::text AND f.last_period::text)))
    GROUP BY s.currency
  ) SELECT jsonb_build_object('count',count(*),'sent',count(envelope),'completed',count(*) FILTER(WHERE state='signed'),
    'average_hours',round(avg(extract(epoch FROM completed_at-created_at)/3600),1),
    'calendar',coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY "day",id) FROM (SELECT * FROM calendar ORDER BY "day",id LIMIT 100) x),'[]'),
    'financial',coalesce((SELECT jsonb_agg(to_jsonb(a)) FROM amounts a),'[]')) INTO result FROM relevant;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.contract_summary(uuid,date) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.contract_summary(uuid,date) TO authenticated;
COMMIT;