BEGIN;

ALTER TABLE public.record_categories
  ADD COLUMN content_markdown text
    CONSTRAINT record_categories_markdown_length CHECK (char_length(content_markdown) <= 12000);

-- Keep the existing category UPDATE policy and version trigger in effect.
GRANT UPDATE (content_markdown) ON public.record_categories TO authenticated;

COMMIT;