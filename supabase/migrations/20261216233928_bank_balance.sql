ALTER TABLE "bank_account_links" ADD COLUMN "bank_balance_minor" bigint;--> statement-breakpoint
ALTER TABLE "bank_account_links" ADD COLUMN "bank_balance_at" timestamp with time zone;