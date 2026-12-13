CREATE TABLE "store"."product_relations" (
	"tenant_id" uuid DEFAULT app.current_tenant_id() NOT NULL,
	"product_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"related_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	CONSTRAINT "product_relations_tenant_id_product_id_kind_related_id_pk" PRIMARY KEY("tenant_id","product_id","kind","related_id"),
	CONSTRAINT "product_relations_kind_valid" CHECK ("store"."product_relations"."kind" in ('up_sell', 'cross_sell')),
	CONSTRAINT "product_relations_not_self" CHECK ("store"."product_relations"."product_id" <> "store"."product_relations"."related_id"),
	CONSTRAINT "product_relations_position_range" CHECK ("store"."product_relations"."position" between 0 and 19)
);
--> statement-breakpoint
ALTER TABLE "store"."product_relations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "store"."categories" ADD COLUMN "image_media_id" uuid;--> statement-breakpoint
ALTER TABLE "store"."categories" ADD COLUMN "banner_media_id" uuid;--> statement-breakpoint
ALTER TABLE "store"."product_option_values" ADD COLUMN "color" text;--> statement-breakpoint
ALTER TABLE "store"."product_options" ADD COLUMN "display" text DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE "store"."product_relations" ADD CONSTRAINT "product_relations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store"."product_relations" ADD CONSTRAINT "product_relations_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "store"."products"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store"."product_relations" ADD CONSTRAINT "product_relations_related_fk" FOREIGN KEY ("tenant_id","related_id") REFERENCES "store"."products"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_relations_related_idx" ON "store"."product_relations" USING btree ("tenant_id","related_id");--> statement-breakpoint
ALTER TABLE "store"."categories" ADD CONSTRAINT "categories_image_fk" FOREIGN KEY ("tenant_id","image_media_id") REFERENCES "store"."media"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store"."categories" ADD CONSTRAINT "categories_banner_fk" FOREIGN KEY ("tenant_id","banner_media_id") REFERENCES "store"."media"("tenant_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store"."product_option_values" ADD CONSTRAINT "product_option_values_color_format" CHECK ("store"."product_option_values"."color" ~ '^#[0-9a-f]{6}$');--> statement-breakpoint
ALTER TABLE "store"."product_options" ADD CONSTRAINT "product_options_display_valid" CHECK ("store"."product_options"."display" in ('text', 'color'));--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "store"."product_relations" AS PERMISSIVE FOR ALL TO "app_rw" USING ("store"."product_relations"."tenant_id" = (select app.current_tenant_id())) WITH CHECK ("store"."product_relations"."tenant_id" = (select app.current_tenant_id()));--> statement-breakpoint
-- Hand-written (ADR 0009): FORCE ROW LEVEL SECURITY and the app role's grant.
ALTER TABLE store.product_relations FORCE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON store.product_relations TO app_rw;--> statement-breakpoint
-- The image cleanup keeps category pictures and banners too. It runs as
-- mm_system, which row-level security shows nothing without a policy of its
-- own (migration 0013): brand logos (0056) got the grant but not the policy,
-- so its check never saw them; both get one here.
GRANT SELECT ON store.categories TO mm_system;--> statement-breakpoint
CREATE POLICY system_media_cleanup ON store.categories FOR SELECT TO mm_system USING (true);--> statement-breakpoint
CREATE POLICY system_media_cleanup ON store.attribute_values FOR SELECT TO mm_system USING (true);--> statement-breakpoint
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
       AND NOT EXISTS (SELECT 1 FROM store.categories k
                        WHERE k.tenant_id = m.tenant_id AND m.id IN (k.image_media_id, k.banner_media_id))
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
