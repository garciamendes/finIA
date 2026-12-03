-- Debts registered directly ("Ana owes me 50"), stored next to settle-up payments.
-- A "debt" row moves the balance the other way from a "payment" row (ADR-039).
ALTER TABLE "settlements" ADD COLUMN "kind" text DEFAULT 'payment' NOT NULL;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_kind" CHECK ("settlements"."kind" in ('payment', 'debt'));