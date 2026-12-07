CREATE TABLE "voice_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "voice_tokens_token_hash_length" CHECK (char_length("voice_tokens"."token_hash") = 64)
);
--> statement-breakpoint
ALTER TABLE "voice_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "assistant_name" text;--> statement-breakpoint
ALTER TABLE "voice_tokens" ADD CONSTRAINT "voice_tokens_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "voice_tokens" ADD CONSTRAINT "voice_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "voice_tokens_household_user_key" ON "voice_tokens" USING btree ("household_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "voice_tokens_token_hash_key" ON "voice_tokens" USING btree ("token_hash");--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_assistant_name_length" CHECK ("profiles"."assistant_name" is null or char_length("profiles"."assistant_name") between 1 and 30);