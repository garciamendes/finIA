CREATE TABLE "investment_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"investment_id" uuid NOT NULL,
	"entered_on" date NOT NULL,
	"value_minor" bigint NOT NULL,
	"contributed_minor" bigint DEFAULT 0 NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "investment_entries_value" CHECK ("investment_entries"."value_minor" >= 0 and "investment_entries"."value_minor" < 100000000000000),
	CONSTRAINT "investment_entries_contributed" CHECK (abs("investment_entries"."contributed_minor") < 100000000000000),
	CONSTRAINT "investment_entries_note_length" CHECK ("investment_entries"."note" is null or char_length("investment_entries"."note") <= 120)
);
--> statement-breakpoint
ALTER TABLE "investment_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "investments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"ownership" text DEFAULT 'shared' NOT NULL,
	"owner_user_id" uuid,
	"color" text DEFAULT 'teal' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "investments_name_length" CHECK (char_length("investments"."name") between 1 and 60),
	CONSTRAINT "investments_kind_check" CHECK ("investments"."kind" in ('fixed_income', 'stocks', 'funds', 'crypto', 'pension', 'real_estate', 'other')),
	CONSTRAINT "investments_ownership_check" CHECK ("investments"."ownership" in ('shared', 'personal')),
	CONSTRAINT "investments_personal_owner" CHECK (("investments"."ownership" = 'shared' and "investments"."owner_user_id" is null) or "investments"."ownership" = 'personal'),
	CONSTRAINT "investments_color_format" CHECK ("investments"."color" ~ '^[a-z]{3,10}$')
);
--> statement-breakpoint
ALTER TABLE "investments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "investments_id_household_key" ON "investments" USING btree ("id","household_id");--> statement-breakpoint
ALTER TABLE "investment_entries" ADD CONSTRAINT "investment_entries_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_entries" ADD CONSTRAINT "investment_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_entries" ADD CONSTRAINT "investment_entries_investment_fk" FOREIGN KEY ("investment_id","household_id") REFERENCES "public"."investments"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investments" ADD CONSTRAINT "investments_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investments" ADD CONSTRAINT "investments_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investments" ADD CONSTRAINT "investments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "investment_entries_investment_idx" ON "investment_entries" USING btree ("investment_id","entered_on");--> statement-breakpoint
CREATE INDEX "investments_household_idx" ON "investments" USING btree ("household_id");
