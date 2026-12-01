CREATE TABLE "budgets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"month" date NOT NULL,
	"amount_minor" bigint NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budgets_month_day" CHECK (extract(day from "budgets"."month") = 1),
	CONSTRAINT "budgets_amount" CHECK ("budgets"."amount_minor" >= 0 and "budgets"."amount_minor" < 100000000000000)
);
--> statement-breakpoint
ALTER TABLE "budgets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "installment_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"total_minor" bigint NOT NULL,
	"installments" smallint NOT NULL,
	"first_on" date NOT NULL,
	"description" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "installment_plans_count" CHECK ("installment_plans"."installments" between 2 and 24),
	CONSTRAINT "installment_plans_total" CHECK ("installment_plans"."total_minor" >= "installment_plans"."installments" and "installment_plans"."total_minor" < 100000000000000)
);
--> statement-breakpoint
ALTER TABLE "installment_plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "recurring_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"type" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"account_id" uuid NOT NULL,
	"to_account_id" uuid,
	"category_id" uuid,
	"description" text,
	"is_private" boolean DEFAULT false NOT NULL,
	"frequency" text NOT NULL,
	"interval_count" smallint DEFAULT 1 NOT NULL,
	"start_on" date NOT NULL,
	"end_on" date,
	"generated_count" integer DEFAULT 0 NOT NULL,
	"next_on" date,
	"paused_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"last_error" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recurring_rules_type_check" CHECK ("recurring_rules"."type" in ('expense', 'income', 'transfer')),
	CONSTRAINT "recurring_rules_amount_positive" CHECK ("recurring_rules"."amount_minor" > 0 and "recurring_rules"."amount_minor" < 100000000000000),
	CONSTRAINT "recurring_rules_transfer_shape" CHECK (("recurring_rules"."type" = 'transfer' and "recurring_rules"."to_account_id" is not null and "recurring_rules"."to_account_id" <> "recurring_rules"."account_id" and "recurring_rules"."category_id" is null)
        or ("recurring_rules"."type" <> 'transfer' and "recurring_rules"."to_account_id" is null)),
	CONSTRAINT "recurring_rules_frequency_check" CHECK ("recurring_rules"."frequency" in ('weekly', 'monthly', 'yearly')),
	CONSTRAINT "recurring_rules_interval" CHECK ("recurring_rules"."interval_count" between 1 and 12),
	CONSTRAINT "recurring_rules_end_after_start" CHECK ("recurring_rules"."end_on" is null or "recurring_rules"."end_on" >= "recurring_rules"."start_on"),
	CONSTRAINT "recurring_rules_description_length" CHECK ("recurring_rules"."description" is null or char_length("recurring_rules"."description") <= 120),
	CONSTRAINT "recurring_rules_private_shape" CHECK (not "recurring_rules"."is_private" or "recurring_rules"."type" <> 'transfer')
);
--> statement-breakpoint
ALTER TABLE "recurring_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "settlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"settled_on" date NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settlements_amount_positive" CHECK ("settlements"."amount_minor" > 0 and "settlements"."amount_minor" < 100000000000000),
	CONSTRAINT "settlements_distinct_members" CHECK ("settlements"."from_user_id" <> "settlements"."to_user_id"),
	CONSTRAINT "settlements_note_length" CHECK ("settlements"."note" is null or char_length("settlements"."note") <= 120)
);
--> statement-breakpoint
ALTER TABLE "settlements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "transaction_splits" (
	"transaction_id" uuid NOT NULL,
	"household_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"share_minor" bigint NOT NULL,
	CONSTRAINT "transaction_splits_transaction_id_user_id_pk" PRIMARY KEY("transaction_id","user_id"),
	CONSTRAINT "transaction_splits_share" CHECK ("transaction_splits"."share_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "transaction_splits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "is_private" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "paid_by" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "split_mode" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "invoice_month" date;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "recurring_rule_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "installment_plan_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "installment_number" smallint;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_category_fk" FOREIGN KEY ("category_id","household_id") REFERENCES "public"."categories"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_account_fk" FOREIGN KEY ("account_id","household_id") REFERENCES "public"."accounts"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_account_fk" FOREIGN KEY ("account_id","household_id") REFERENCES "public"."accounts"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_to_account_fk" FOREIGN KEY ("to_account_id","household_id") REFERENCES "public"."accounts"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_category_fk" FOREIGN KEY ("category_id","household_id") REFERENCES "public"."categories"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_to_user_id_users_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction_splits" ADD CONSTRAINT "transaction_splits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transaction_splits" ADD CONSTRAINT "transaction_splits_transaction_fk" FOREIGN KEY ("transaction_id","household_id") REFERENCES "public"."transactions"("id","household_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "budgets_category_month_key" ON "budgets" USING btree ("household_id","category_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "installment_plans_id_household_key" ON "installment_plans" USING btree ("id","household_id");--> statement-breakpoint
CREATE INDEX "recurring_rules_due_idx" ON "recurring_rules" USING btree ("next_on");--> statement-breakpoint
CREATE INDEX "recurring_rules_household_idx" ON "recurring_rules" USING btree ("household_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recurring_rules_id_household_key" ON "recurring_rules" USING btree ("id","household_id");--> statement-breakpoint
CREATE INDEX "settlements_household_idx" ON "settlements" USING btree ("household_id","settled_on");--> statement-breakpoint
CREATE INDEX "transaction_splits_household_idx" ON "transaction_splits" USING btree ("household_id");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "auth"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recurring_rule_fk" FOREIGN KEY ("recurring_rule_id","household_id") REFERENCES "public"."recurring_rules"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_installment_plan_fk" FOREIGN KEY ("installment_plan_id","household_id") REFERENCES "public"."installment_plans"("id","household_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transactions_invoice_idx" ON "transactions" USING btree ("household_id","account_id","invoice_month");--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_rule_occurrence_key" ON "transactions" USING btree ("recurring_rule_id","occurred_on");--> statement-breakpoint
CREATE INDEX "transactions_installment_plan_idx" ON "transactions" USING btree ("installment_plan_id");--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_split_mode_check" CHECK ("transactions"."split_mode" is null or "transactions"."split_mode" in ('equal', 'percentage', 'fixed'));--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_split_shape" CHECK ("transactions"."split_mode" is null or ("transactions"."type" = 'expense' and not "transactions"."is_private"));--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_private_shape" CHECK (not "transactions"."is_private" or "transactions"."type" <> 'transfer');--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_invoice_month_day" CHECK ("transactions"."invoice_month" is null or extract(day from "transactions"."invoice_month") = 1);--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_installment_shape" CHECK (("transactions"."installment_plan_id" is null and "transactions"."installment_number" is null)
        or ("transactions"."installment_plan_id" is not null and "transactions"."installment_number" between 1 and 24));