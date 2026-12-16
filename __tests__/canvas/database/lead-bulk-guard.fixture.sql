-- Frozen dependency from API/20261120233000_assistant_lead_bulk_operations.sql.
CREATE FUNCTION public.guard_assistant_lead_bulk_session() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin') THEN
    IF TG_OP = 'UPDATE' AND coalesce(OLD.details ? 'lead_bulk_user_session', false) THEN
      -- The web app stops turns by updating only details.status. Keep that
      -- path working without letting it replace or reactivate the user action.
      IF (NEW.details - 'status') IS NOT DISTINCT FROM (OLD.details - 'status')
         AND OLD.details->>'status' = 'running' AND NEW.details->>'status' IN ('cancelled','stopped')
         AND NEW.id = OLD.id AND NEW.site_id = OLD.site_id AND NEW.instance_id = OLD.instance_id
         AND NEW.user_id IS NOT DISTINCT FROM OLD.user_id AND NEW.trusted_user_action = OLD.trusted_user_action
         AND NEW.log_type = OLD.log_type AND NEW.message = OLD.message AND NEW.created_at = OLD.created_at THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'Bulk lead session is server-owned' USING ERRCODE = '42501';
    END IF;
    IF coalesce(NEW.details ? 'lead_bulk_user_session', false) THEN
      RAISE EXCEPTION 'Bulk lead session is server-owned' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
