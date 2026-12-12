ALTER TABLE "store"."slug_redirects" DROP CONSTRAINT "slug_redirects_entity_type_valid";--> statement-breakpoint
ALTER TABLE "store"."attribute_value_translations" ADD COLUMN "slug" text;--> statement-breakpoint
ALTER TABLE "store"."attribute_values" ADD COLUMN "media_id" uuid;--> statement-breakpoint
-- Brand pages (theme-replacement-plan D5): a slug for each brand label, made
-- like the app's slugify (spaces and punctuation become hyphens; Bangla
-- signs such as the virama are letters' marks and stay), "-2", "-3"
-- on a clash. New and renamed brands get theirs from the app.
WITH brand_labels AS (
  SELECT avt.tenant_id, avt.value_id, avt.locale, avt.attribute_id,
    coalesce(nullif(trim(both '-' from regexp_replace(lower(avt.label), '[][[:space:][:cntrl:]!"#$%&''()*+,./:;<=>?@\\^_`{|}~।॥‘’“”–—…-]+', '-', 'g')), ''),
             'brand-' || right(avt.value_id::text, 8)) AS base
  FROM "store"."attribute_value_translations" avt
  JOIN "store"."attributes" a ON a.tenant_id = avt.tenant_id AND a.id = avt.attribute_id AND a.key = 'brand'
), numbered AS (
  SELECT *, row_number() OVER (PARTITION BY tenant_id, attribute_id, locale, base ORDER BY value_id) AS n
  FROM brand_labels
)
UPDATE "store"."attribute_value_translations" avt
   SET slug = CASE WHEN numbered.n = 1 THEN numbered.base ELSE numbered.base || '-' || numbered.n END
  FROM numbered
 WHERE avt.tenant_id = numbered.tenant_id AND avt.value_id = numbered.value_id AND avt.locale = numbered.locale;--> statement-breakpoint
ALTER TABLE "store"."attribute_values" ADD CONSTRAINT "attribute_values_media_fk" FOREIGN KEY ("tenant_id","media_id") REFERENCES "store"."media"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store"."attribute_value_translations" ADD CONSTRAINT "attribute_value_translations_slug_unique" UNIQUE("tenant_id","attribute_id","locale","slug");--> statement-breakpoint
ALTER TABLE "store"."attribute_value_translations" ADD CONSTRAINT "attribute_value_translations_slug_format" CHECK ("store"."attribute_value_translations"."slug" = lower("store"."attribute_value_translations"."slug") and char_length("store"."attribute_value_translations"."slug") between 1 and 120 and "store"."attribute_value_translations"."slug" !~ '(^-|-$|--|[[:space:]/?#%&])');--> statement-breakpoint
ALTER TABLE "store"."slug_redirects" ADD CONSTRAINT "slug_redirects_entity_type_valid" CHECK ("store"."slug_redirects"."entity_type" in ('product', 'category', 'collection', 'page', 'brand'));--> statement-breakpoint
-- The image cleanup keeps brand logos too.
GRANT SELECT ON store.attribute_values TO mm_system;--> statement-breakpoint
-- The function belongs to mm_system (migration 0013), so it is replaced as mm_system.
SET ROLE mm_system;--> statement-breakpoint
CREATE OR REPLACE FUNCTION app.media_cleanup(max_rows integer DEFAULT 500)
  RETURNS TABLE (tenant_id uuid, sha256 text, mime text)
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
  WITH doomed AS (
    SELECT m.id FROM store.media m
     WHERE m.unused_since < now() - interval '7 days'
       AND NOT EXISTS (SELECT 1 FROM store.product_media pm
                        WHERE pm.tenant_id = m.tenant_id AND pm.media_id = m.id)
       AND NOT EXISTS (SELECT 1 FROM store.variants v
                        WHERE v.tenant_id = m.tenant_id AND v.image_media_id = m.id)
       AND NOT EXISTS (SELECT 1 FROM store.theme_media tm
                        WHERE tm.tenant_id = m.tenant_id AND tm.media_id = m.id)
       AND NOT EXISTS (SELECT 1 FROM store.attribute_values av
                        WHERE av.tenant_id = m.tenant_id AND av.media_id = m.id)
     ORDER BY m.unused_since
     LIMIT least(max_rows, 1000)
     FOR UPDATE SKIP LOCKED
  ), deleted AS (
    DELETE FROM store.media m USING doomed d WHERE m.id = d.id
    RETURNING m.tenant_id, m.mime, m.files
  )
  SELECT DISTINCT d.tenant_id, f.value ->> 'sha256', d.mime
    FROM deleted d CROSS JOIN LATERAL jsonb_array_elements(d.files) f
   WHERE NOT EXISTS (
     -- Every part of the statement sees the same snapshot, so the rows being
     -- deleted are still visible here: leave them out explicitly.
     SELECT 1 FROM store.media keep
      WHERE keep.tenant_id = d.tenant_id
        AND keep.id NOT IN (SELECT id FROM doomed)
        AND keep.files @> jsonb_build_array(jsonb_build_object('sha256', f.value ->> 'sha256')))
$$;--> statement-breakpoint
RESET ROLE;
