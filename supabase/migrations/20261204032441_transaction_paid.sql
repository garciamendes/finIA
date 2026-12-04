ALTER TABLE "transactions" ADD COLUMN "paid_on" date;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "affects_balance" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_affects_balance_paid" CHECK ("transactions"."affects_balance" or "transactions"."paid_on" is not null);