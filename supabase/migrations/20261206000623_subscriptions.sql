CREATE TABLE "subscription_dismissals" (
	"user_id" uuid NOT NULL,
	"household_id" uuid NOT NULL,
	"key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_dismissals_user_id_household_id_key_pk" PRIMARY KEY("user_id","household_id","key"),
	CONSTRAINT "subscription_dismissals_key_length" CHECK (char_length("subscription_dismissals"."key") between 1 and 120)
);
--> statement-breakpoint
ALTER TABLE "subscription_dismissals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD COLUMN "subscriptions" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "subscription_dismissals" ADD CONSTRAINT "subscription_dismissals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_dismissals" ADD CONSTRAINT "subscription_dismissals_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;