ALTER TABLE "orgs" ADD COLUMN "paid_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "plan_overrides" ADD COLUMN "minutes" integer;--> statement-breakpoint
ALTER TABLE "plan_overrides" ADD COLUMN "rounds" integer;--> statement-breakpoint
ALTER TABLE "plan_overrides" ADD COLUMN "rest_between_rounds_s" integer;--> statement-breakpoint
ALTER TABLE "routine_exercises" ADD COLUMN "resumed_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_threads_coach_uq" ON "ai_threads" USING btree ("org_id","client_id") WHERE "ai_threads"."kind" = 'coach';