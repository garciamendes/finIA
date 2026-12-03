CREATE TABLE "settlement_receipts" (
	"settlement_id" uuid PRIMARY KEY NOT NULL,
	"household_id" uuid NOT NULL,
	"storage_path" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settlement_receipts_size" CHECK ("settlement_receipts"."size_bytes" > 0 and "settlement_receipts"."size_bytes" <= 10485760),
	CONSTRAINT "settlement_receipts_file_name_length" CHECK (char_length("settlement_receipts"."file_name") between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "settlement_receipts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "settlements" ADD COLUMN "settles_id" uuid;--> statement-breakpoint
ALTER TABLE "settlement_receipts" ADD CONSTRAINT "settlement_receipts_settlement_id_settlements_id_fk" FOREIGN KEY ("settlement_id") REFERENCES "public"."settlements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlement_receipts" ADD CONSTRAINT "settlement_receipts_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlement_receipts" ADD CONSTRAINT "settlement_receipts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "settlement_receipts_storage_path_key" ON "settlement_receipts" USING btree ("storage_path");--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_settles_id_settlements_id_fk" FOREIGN KEY ("settles_id") REFERENCES "public"."settlements"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "settlements_settles_idx" ON "settlements" USING btree ("settles_id");--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_settles_payment" CHECK ("settlements"."settles_id" is null or "settlements"."kind" = 'payment');