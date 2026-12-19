BEGIN;

CREATE UNIQUE INDEX assets_record_cover_site_idx ON public.assets (id, site_id);
ALTER TABLE public.record_categories
  ADD COLUMN cover_asset_id uuid,
  ADD COLUMN cover_position smallint NOT NULL DEFAULT 50 CHECK (cover_position BETWEEN 0 AND 100),
  ADD CONSTRAINT record_category_single_cover CHECK (cover_asset_id IS NULL OR cover_preset IS NULL),
  ADD CONSTRAINT record_category_cover_asset FOREIGN KEY (cover_asset_id, site_id)
    REFERENCES public.assets (id, site_id) ON DELETE SET NULL (cover_asset_id);
CREATE INDEX record_category_cover_lookup ON public.record_categories (cover_asset_id, site_id)
  WHERE cover_asset_id IS NOT NULL;

-- Check visibility under the caller's asset policies, not just FK existence.
CREATE FUNCTION records_presentation_private.validate_cover_asset() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.cover_asset_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM public.assets a WHERE a.id = NEW.cover_asset_id AND a.site_id = NEW.site_id
      AND a.canvas_import_source_id IS NULL
      AND a.file_type IN ('image/jpeg','image/png','image/webp','image/gif','image/avif')
  ) THEN
    RAISE EXCEPTION 'Cover image unavailable';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION records_presentation_private.validate_cover_asset() FROM PUBLIC;
CREATE TRIGGER validate_record_category_cover BEFORE INSERT OR UPDATE OF cover_asset_id, cover_position, site_id
  ON public.record_categories FOR EACH ROW EXECUTE FUNCTION records_presentation_private.validate_cover_asset();
GRANT UPDATE (cover_asset_id, cover_position) ON public.record_categories TO authenticated;

COMMIT;