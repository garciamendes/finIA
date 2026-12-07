CREATE TABLE "household_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"sender_id" uuid,
	"recipient_id" uuid NOT NULL,
	"to_all" boolean DEFAULT false NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "household_notices_body_length" CHECK (char_length(btrim("household_notices"."body")) between 1 and 500)
);
--> statement-breakpoint
ALTER TABLE "household_notices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "notices" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "household_notices" ADD CONSTRAINT "household_notices_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_notices" ADD CONSTRAINT "household_notices_sender_id_users_id_fk" FOREIGN KEY ("sender_id") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "household_notices" ADD CONSTRAINT "household_notices_recipient_id_users_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "household_notices_recipient_idx" ON "household_notices" USING btree ("recipient_id","household_id","created_at");--> statement-breakpoint
CREATE INDEX "household_notices_sender_idx" ON "household_notices" USING btree ("sender_id","household_id","created_at");--> statement-breakpoint
CREATE INDEX "household_notices_batch_idx" ON "household_notices" USING btree ("batch_id");