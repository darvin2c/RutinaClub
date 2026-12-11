CREATE TABLE "ai_approvals" (
	"thread_id" text NOT NULL,
	"key" text NOT NULL,
	"result" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_approvals_thread_id_key_pk" PRIMARY KEY("thread_id","key")
);
--> statement-breakpoint
CREATE TABLE "ai_draft_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"draft_id" text NOT NULL,
	"number" integer NOT NULL,
	"content" jsonb NOT NULL,
	"why" text,
	"cause" text NOT NULL,
	"changes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"overrides" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"choices" jsonb,
	"facts" jsonb,
	"created_by_id" text,
	"message_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_drafts" (
	"id" text PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"kind" text NOT NULL,
	"current_version" integer DEFAULT 0 NOT NULL,
	"approved_version" integer,
	"base" jsonb,
	CONSTRAINT "ai_drafts_thread_id_unique" UNIQUE("thread_id")
);
--> statement-breakpoint
CREATE TABLE "ai_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"author_kind" text NOT NULL,
	"author_id" text,
	"body" text DEFAULT '' NOT NULL,
	"written_by" text,
	"parts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"run_id" text,
	"status" text DEFAULT 'done' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_run_events" (
	"run_id" text NOT NULL,
	"seq" integer NOT NULL,
	"event" text NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_run_events_run_id_seq_pk" PRIMARY KEY("run_id","seq")
);
--> statement-breakpoint
CREATE TABLE "ai_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"purpose" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"input" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error" text,
	"created_by_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ai_threads" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"kind" text NOT NULL,
	"client_id" text,
	"title" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"request" text,
	"proposal_id" text,
	"template_id" text,
	"provider" text NOT NULL,
	"client_note" jsonb,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"discarded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text,
	"user_id" text,
	"purpose" text NOT NULL,
	"provider" text NOT NULL,
	"model" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"thread_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diet_meal_items" (
	"id" text PRIMARY KEY NOT NULL,
	"meal_id" text NOT NULL,
	"food_id" text NOT NULL,
	"portion_label" text NOT NULL,
	"portion_count" double precision NOT NULL,
	"grams" double precision NOT NULL,
	"order" integer NOT NULL,
	"kcal" double precision NOT NULL,
	"protein_g" double precision NOT NULL,
	"carbs_g" double precision NOT NULL,
	"fat_g" double precision NOT NULL
);
--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "energy" jsonb;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "approved_by" text;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "thread_id" text;--> statement-breakpoint
ALTER TABLE "diets" ADD COLUMN "draft_version_id" text;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "pattern" text;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "joint_load" jsonb;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "impact" boolean;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "timed" boolean;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "stance" text;--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "free_weight" boolean;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "allergens" jsonb;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "planner" boolean;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "diet" jsonb;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "meal_types" jsonb;--> statement-breakpoint
ALTER TABLE "foods" ADD COLUMN "default_portion" text;--> statement-breakpoint
ALTER TABLE "routine_days" ADD COLUMN "weekday" integer;--> statement-breakpoint
ALTER TABLE "routine_days" ADD COLUMN "est_minutes" integer;--> statement-breakpoint
ALTER TABLE "routine_exercises" ADD COLUMN "duration_s" integer;--> statement-breakpoint
ALTER TABLE "routine_exercises" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "routine_exercises" ADD COLUMN "paused_reason" text;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "split" text;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "progression" text;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "approved_by" text;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "thread_id" text;--> statement-breakpoint
ALTER TABLE "routines" ADD COLUMN "draft_version_id" text;--> statement-breakpoint
ALTER TABLE "ai_approvals" ADD CONSTRAINT "ai_approvals_thread_id_ai_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."ai_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_draft_versions" ADD CONSTRAINT "ai_draft_versions_draft_id_ai_drafts_id_fk" FOREIGN KEY ("draft_id") REFERENCES "public"."ai_drafts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_draft_versions" ADD CONSTRAINT "ai_draft_versions_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_drafts" ADD CONSTRAINT "ai_drafts_thread_id_ai_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."ai_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_thread_id_ai_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."ai_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_messages" ADD CONSTRAINT "ai_messages_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_run_events" ADD CONSTRAINT "ai_run_events_run_id_ai_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."ai_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_thread_id_ai_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."ai_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_created_by_id_user_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_threads" ADD CONSTRAINT "ai_threads_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_threads" ADD CONSTRAINT "ai_threads_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_threads" ADD CONSTRAINT "ai_threads_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_meal_id_diet_meals_id_fk" FOREIGN KEY ("meal_id") REFERENCES "public"."diet_meals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diet_meal_items" ADD CONSTRAINT "diet_meal_items_food_id_foods_id_fk" FOREIGN KEY ("food_id") REFERENCES "public"."foods"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_draft_versions_number_uq" ON "ai_draft_versions" USING btree ("draft_id","number");--> statement-breakpoint
CREATE INDEX "ai_messages_thread_idx" ON "ai_messages" USING btree ("thread_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_runs_thread_idx" ON "ai_runs" USING btree ("thread_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_threads_org_idx" ON "ai_threads" USING btree ("org_id","status","last_activity_at");--> statement-breakpoint
CREATE INDEX "ai_threads_client_idx" ON "ai_threads" USING btree ("org_id","client_id");--> statement-breakpoint
CREATE INDEX "ai_usage_org_idx" ON "ai_usage" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "diet_meal_items_meal_idx" ON "diet_meal_items" USING btree ("meal_id");--> statement-breakpoint
ALTER TABLE "diets" ADD CONSTRAINT "diets_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routines" ADD CONSTRAINT "routines_approved_by_user_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Lo que ya existía queda como «legado»: sus intercambios y su menú de ejemplo se siguen mostrando como hoy.
UPDATE "routines" SET "source" = 'legado';--> statement-breakpoint
UPDATE "diets" SET "source" = 'legado';
