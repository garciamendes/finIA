CREATE TABLE "challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"month" date NOT NULL,
	"kind" text NOT NULL,
	"category_id" uuid,
	"target" smallint,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "challenges_kind_check" CHECK ("challenges"."kind" in ('no_category', 'spend_less', 'no_spend_days', 'daily_log')),
	CONSTRAINT "challenges_month_day" CHECK (extract(day from "challenges"."month") = 1),
	CONSTRAINT "challenges_kind_fields" CHECK (("challenges"."kind" = 'no_category') = ("challenges"."category_id" is not null) and ("challenges"."kind" = 'no_spend_days') = ("challenges"."target" is not null)),
	CONSTRAINT "challenges_target_range" CHECK ("challenges"."target" is null or "challenges"."target" between 1 and 31)
);
--> statement-breakpoint
ALTER TABLE "challenges" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "weekly" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "challenges" ADD CONSTRAINT "challenges_category_fk" FOREIGN KEY ("category_id","household_id") REFERENCES "public"."categories"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "challenges_household_month_kind_key" ON "challenges" USING btree ("household_id","month","kind");