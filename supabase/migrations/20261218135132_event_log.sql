CREATE TABLE "app_lock_sessions" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_lock_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "event_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"category" text NOT NULL,
	"action" text NOT NULL,
	"outcome" text DEFAULT 'success' NOT NULL,
	"actor_id" uuid,
	"household_id" uuid,
	"target_table" text,
	"target_id" text,
	"ip" text,
	"user_agent" text,
	"sensitive" boolean DEFAULT false NOT NULL,
	"sensitive_fields" text[] DEFAULT '{}'::text[] NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "event_log_category" CHECK ("event_log"."category" in ('auth', 'security', 'data', 'api', 'system')),
	CONSTRAINT "event_log_outcome" CHECK ("event_log"."outcome" in ('success', 'failure', 'denied'))
);
--> statement-breakpoint
ALTER TABLE "event_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app_lock_sessions" ADD CONSTRAINT "app_lock_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_lock_sessions_user_idx" ON "app_lock_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "event_log_actor_idx" ON "event_log" USING btree ("actor_id","occurred_at");--> statement-breakpoint
CREATE INDEX "event_log_household_idx" ON "event_log" USING btree ("household_id","occurred_at");--> statement-breakpoint
CREATE INDEX "event_log_occurred_idx" ON "event_log" USING btree ("occurred_at");