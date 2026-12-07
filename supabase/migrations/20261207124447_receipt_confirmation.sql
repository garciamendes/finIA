ALTER TABLE "notification_preferences" ADD COLUMN "incomes" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "recurring_rules" ADD COLUMN "confirm_receipt" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "awaiting_receipt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_awaiting_receipt_income" CHECK (not "transactions"."awaiting_receipt" or "transactions"."type" = 'income');