CREATE TABLE "ai_usage" (
	"household_id" uuid NOT NULL,
	"month" date NOT NULL,
	"feature" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_household_id_month_feature_pk" PRIMARY KEY("household_id","month","feature"),
	CONSTRAINT "ai_usage_feature_check" CHECK ("ai_usage"."feature" in ('entry', 'receipt', 'categorize', 'summary', 'chat', 'explain')),
	CONSTRAINT "ai_usage_month_day" CHECK (extract(day from "ai_usage"."month") = 1),
	CONSTRAINT "ai_usage_counts" CHECK ("ai_usage"."requests" >= 0 and "ai_usage"."input_tokens" >= 0 and "ai_usage"."output_tokens" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "ai_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;