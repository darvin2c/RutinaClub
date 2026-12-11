CREATE TABLE "client_assignments" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"client_id" text NOT NULL,
	"staff_id" text NOT NULL,
	"discipline" text NOT NULL,
	"from" timestamp with time zone DEFAULT now() NOT NULL,
	"to" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "client_injuries" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"joint" text NOT NULL,
	"side" text,
	"description" text NOT NULL,
	"since" date,
	"status" text DEFAULT 'activa' NOT NULL,
	"source" text NOT NULL,
	"confirmed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_profile_changes" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"field" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"by_user_id" text,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"goal" text,
	"goal_detail" text,
	"target_weight_kg" double precision,
	"target_date" date,
	"level" text,
	"experience" text,
	"equipment" jsonb,
	"days_per_week" integer,
	"preferred_weekdays" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"session_minutes" integer,
	"time_of_day" text,
	"activity" text,
	"training_likes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"training_dislikes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"food_style" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"allergies" jsonb,
	"intolerances" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"food_dislikes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"injuries_answered" boolean DEFAULT false NOT NULL,
	"height_cm" double precision,
	"weight_kg" double precision,
	"birth_date" date,
	"sex" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "parq_responses" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"answers" jsonb NOT NULL,
	"status" text NOT NULL,
	"attested_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk_signals" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"joint" text,
	"detail" text NOT NULL,
	"source_type" text NOT NULL,
	"source_ref_id" text,
	"quote" text,
	"org_id" text,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"closed_by" text,
	"close_note" text
);
--> statement-breakpoint
ALTER TABLE "invitations" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "origin" text DEFAULT 'invited' NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "channel" text DEFAULT 'email' NOT NULL;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "disciplines" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "district" text;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "catalog_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "auto_approve_equipment_swaps" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "trial_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "trial_ends_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "platform_role" text;--> statement-breakpoint
ALTER TABLE "client_assignments" ADD CONSTRAINT "client_assignments_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_assignments" ADD CONSTRAINT "client_assignments_client_id_user_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_assignments" ADD CONSTRAINT "client_assignments_staff_id_user_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_injuries" ADD CONSTRAINT "client_injuries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_injuries" ADD CONSTRAINT "client_injuries_confirmed_by_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_profile_changes" ADD CONSTRAINT "client_profile_changes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_profile_changes" ADD CONSTRAINT "client_profile_changes_by_user_id_user_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_profiles" ADD CONSTRAINT "client_profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parq_responses" ADD CONSTRAINT "parq_responses_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_signals" ADD CONSTRAINT "risk_signals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_signals" ADD CONSTRAINT "risk_signals_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "risk_signals" ADD CONSTRAINT "risk_signals_closed_by_user_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "client_assignments_client_idx" ON "client_assignments" USING btree ("org_id","client_id");--> statement-breakpoint
CREATE INDEX "client_assignments_staff_idx" ON "client_assignments" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "client_injuries_user_idx" ON "client_injuries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "client_profile_changes_user_idx" ON "client_profile_changes" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "parq_responses_user_idx" ON "parq_responses" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "risk_signals_user_idx" ON "risk_signals" USING btree ("user_id","closed_at");--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_code_unique" UNIQUE("code");--> statement-breakpoint
-- La ficha es de la persona: se copia lo del cuerpo desde la fila de cliente más reciente (el objetivo viejo es texto libre: va a goal_detail).
INSERT INTO "client_profiles" ("user_id", "goal_detail", "height_cm", "birth_date", "sex")
SELECT DISTINCT ON ("user_id") "user_id", "goal", "height_cm", "birth_date", "sex"
FROM "clients"
WHERE "goal" IS NOT NULL OR "height_cm" IS NOT NULL OR "birth_date" IS NOT NULL OR "sex" IS NOT NULL
ORDER BY "user_id", "created_at" DESC
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- Disciplinas del equipo actual: lo que sus permisos de hoy ya les dejan armar.
UPDATE "memberships" SET "disciplines" = '["training"]'::jsonb WHERE "role" = 'trainer';--> statement-breakpoint
UPDATE "memberships" SET "disciplines" = '["nutrition"]'::jsonb WHERE "role" = 'nutritionist';--> statement-breakpoint
UPDATE "memberships" SET "disciplines" = '["training","nutrition"]'::jsonb WHERE "role" IN ('owner', 'admin');--> statement-breakpoint
-- Historial de asignaciones: la actual, desde que es cliente.
INSERT INTO "client_assignments" ("id", "org_id", "client_id", "staff_id", "discipline", "from")
SELECT gen_random_uuid()::text, "org_id", "user_id", "trainer_id", 'training', "created_at" FROM "clients" WHERE "trainer_id" IS NOT NULL;--> statement-breakpoint
INSERT INTO "client_assignments" ("id", "org_id", "client_id", "staff_id", "discipline", "from")
SELECT gen_random_uuid()::text, "org_id", "user_id", "nutritionist_id", 'nutrition', "created_at" FROM "clients" WHERE "nutritionist_id" IS NOT NULL;
