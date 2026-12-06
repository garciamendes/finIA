CREATE TABLE "bank_account_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"provider_account_id" text NOT NULL,
	"account_id" uuid NOT NULL,
	"label" text NOT NULL,
	"last_synced_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_account_links_provider_length" CHECK (char_length("bank_account_links"."provider_account_id") between 1 and 100),
	CONSTRAINT "bank_account_links_label_length" CHECK (char_length("bank_account_links"."label") between 1 and 120)
);
--> statement-breakpoint
ALTER TABLE "bank_account_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "bank_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text DEFAULT 'pluggy' NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_enc" text NOT NULL,
	"item_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"auto_import" boolean DEFAULT false NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_connections_provider_check" CHECK ("bank_connections"."provider" in ('pluggy')),
	CONSTRAINT "bank_connections_client_id_length" CHECK (char_length("bank_connections"."client_id") between 1 and 200),
	CONSTRAINT "bank_connections_secret_length" CHECK (char_length("bank_connections"."client_secret_enc") between 1 and 1000),
	CONSTRAINT "bank_connections_items" CHECK (cardinality("bank_connections"."item_ids") <= 10),
	CONSTRAINT "bank_connections_error_length" CHECK ("bank_connections"."last_error" is null or char_length("bank_connections"."last_error") <= 200)
);
--> statement-breakpoint
ALTER TABLE "bank_connections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_batches" DROP CONSTRAINT "import_batches_source_check";--> statement-breakpoint
CREATE UNIQUE INDEX "bank_account_links_provider_key" ON "bank_account_links" USING btree ("connection_id","provider_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_account_links_account_key" ON "bank_account_links" USING btree ("connection_id","account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_connections_household_user_key" ON "bank_connections" USING btree ("household_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bank_connections_id_household_key" ON "bank_connections" USING btree ("id","household_id");--> statement-breakpoint
ALTER TABLE "bank_account_links" ADD CONSTRAINT "bank_account_links_connection_fk" FOREIGN KEY ("connection_id","household_id") REFERENCES "public"."bank_connections"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_account_links" ADD CONSTRAINT "bank_account_links_account_fk" FOREIGN KEY ("account_id","household_id") REFERENCES "public"."accounts"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_connections" ADD CONSTRAINT "bank_connections_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_connections" ADD CONSTRAINT "bank_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_source_check" CHECK ("import_batches"."source" in ('csv', 'ofx', 'bank'));