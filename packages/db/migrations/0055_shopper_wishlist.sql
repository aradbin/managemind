CREATE TABLE "store"."shopper_wishlist" (
	"tenant_id" uuid DEFAULT app.current_tenant_id() NOT NULL,
	"user_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shopper_wishlist_pk" PRIMARY KEY("tenant_id","user_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "store"."shopper_wishlist" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "store"."shopper_wishlist" ADD CONSTRAINT "shopper_wishlist_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "platform"."tenants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store"."shopper_wishlist" ADD CONSTRAINT "shopper_wishlist_user_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "store"."shopper_users"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store"."shopper_wishlist" ADD CONSTRAINT "shopper_wishlist_product_fk" FOREIGN KEY ("tenant_id","product_id") REFERENCES "store"."products"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shopper_wishlist_product_idx" ON "store"."shopper_wishlist" USING btree ("tenant_id","product_id");--> statement-breakpoint
CREATE POLICY "tenant_isolation" ON "store"."shopper_wishlist" AS PERMISSIVE FOR ALL TO "app_rw" USING ("store"."shopper_wishlist"."tenant_id" = (select app.current_tenant_id())) WITH CHECK ("store"."shopper_wishlist"."tenant_id" = (select app.current_tenant_id()));--> statement-breakpoint
-- Hand-written (ADR 0009): FORCE ROW LEVEL SECURITY and the app role's grant.
ALTER TABLE store.shopper_wishlist FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON store.shopper_wishlist TO app_rw;
