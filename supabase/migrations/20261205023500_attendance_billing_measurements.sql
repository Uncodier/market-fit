BEGIN;
-- Quantities only: capturing usage is not a Stripe operation or a posted invoice.
CREATE TABLE attendance_private.billing_measurements (
  site_id uuid NOT NULL REFERENCES public.sites(id), request_id uuid NOT NULL,
  measured_at timestamptz NOT NULL DEFAULT clock_timestamp(), measured_by uuid NOT NULL,
  included integer NOT NULL CHECK(included>=0), active integer NOT NULL CHECK(active>=0),
  additional integer NOT NULL CHECK(additional=greatest(active-included,0)),
  authorized_additional integer NOT NULL CHECK(authorized_additional>=0),
  PRIMARY KEY(site_id,request_id)
);
REVOKE ALL ON attendance_private.billing_measurements FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.attendance_measure_billing(p_site_id uuid,p_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE usage jsonb; result attendance_private.billing_measurements;
BEGIN
  PERFORM attendance_private.lock_site(p_site_id,true);
  IF p_request_id IS NULL OR NOT EXISTS(SELECT FROM public.sites s WHERE s.id=p_site_id AND s.user_id=auth.uid()) THEN
    RAISE EXCEPTION 'Billing owner required';
  END IF;
  SELECT * INTO result FROM attendance_private.billing_measurements WHERE site_id=p_site_id AND request_id=p_request_id;
  IF NOT FOUND THEN
    usage:=attendance_private.usage(p_site_id);
    INSERT INTO attendance_private.billing_measurements(site_id,request_id,measured_by,included,active,additional,authorized_additional)
      VALUES(p_site_id,p_request_id,auth.uid(),(usage->>'included')::integer,(usage->>'active')::integer,
        (usage->>'additional')::integer,(usage->>'authorizedAdditional')::integer) RETURNING * INTO result;
  END IF;
  RETURN jsonb_build_object('id',result.request_id,'measuredAt',result.measured_at,'included',result.included,'active',result.active,
    'additional',result.additional,'authorizedAdditional',result.authorized_additional);
END $$;
REVOKE ALL ON FUNCTION public.attendance_measure_billing(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.attendance_measure_billing(uuid,uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;