CREATE TABLE "client_use_days" (
	"org_id" text NOT NULL,
	"client_user_id" text NOT NULL,
	"date" date NOT NULL,
	CONSTRAINT "client_use_days_org_id_client_user_id_date_pk" PRIMARY KEY("org_id","client_user_id","date")
);
--> statement-breakpoint
CREATE TABLE "report_summaries" (
	"org_id" text NOT NULL,
	"period" text NOT NULL,
	"from" date NOT NULL,
	"facts_key" text NOT NULL,
	"text" text NOT NULL,
	"written_by" text NOT NULL,
	"bullets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "report_summaries_org_id_period_from_pk" PRIMARY KEY("org_id","period","from")
);
--> statement-breakpoint
ALTER TABLE "client_active_month" ADD COLUMN "first_use_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "client_active_month" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "usage_since" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "client_use_days" ADD CONSTRAINT "client_use_days_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_use_days" ADD CONSTRAINT "client_use_days_client_user_id_user_id_fk" FOREIGN KEY ("client_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "report_summaries" ADD CONSTRAINT "report_summaries_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;