CREATE TABLE "alerts" (
	"id" text PRIMARY KEY NOT NULL,
	"visit_client_id" text NOT NULL,
	"beneficiary_id" text NOT NULL,
	"codes" text[] NOT NULL,
	"urgent" boolean NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_at" timestamp with time zone,
	"handled_by" text,
	"org_path" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "asha_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"anm_user_id" text,
	"village_id" text NOT NULL,
	"onboarded_at" timestamp with time zone,
	"short_prompts" boolean DEFAULT false NOT NULL,
	"quiet_mode" boolean DEFAULT false NOT NULL,
	"speech_rate" real DEFAULT 1 NOT NULL,
	"completed_visits" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"detail" jsonb
);
--> statement-breakpoint
CREATE TABLE "beneficiaries" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"household_id" text,
	"asha_user_id" text NOT NULL,
	"husband_name" text,
	"expected_delivery_date" timestamp with time zone,
	"date_of_birth" timestamp with time zone,
	"consent_given" boolean DEFAULT false NOT NULL,
	"org_path" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "consents" (
	"id" text PRIMARY KEY NOT NULL,
	"beneficiary_id" text NOT NULL,
	"purpose" text NOT NULL,
	"given_at" timestamp with time zone NOT NULL,
	"recorded_by" text NOT NULL,
	"withdrawn_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "emergencies" (
	"id" text PRIMARY KEY NOT NULL,
	"asha_user_id" text NOT NULL,
	"beneficiary_id" text,
	"problem" text,
	"landmark" text,
	"status" text DEFAULT 'open' NOT NULL,
	"raised_at" timestamp with time zone NOT NULL,
	"handled_at" timestamp with time zone,
	"handled_by" text,
	"org_path" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "households" (
	"id" text PRIMARY KEY NOT NULL,
	"head_name" text NOT NULL,
	"landmark" text,
	"org_path" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incentive_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"asha_user_id" text NOT NULL,
	"task_type" text NOT NULL,
	"amount_rupees" real NOT NULL,
	"status" text NOT NULL,
	"visit_client_id" text,
	"month" text NOT NULL,
	"org_path" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "org_units" (
	"id" text PRIMARY KEY NOT NULL,
	"level" text NOT NULL,
	"parent_id" text,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings_versions" (
	"version" integer PRIMARY KEY NOT NULL,
	"values" jsonb NOT NULL,
	"changed_by" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note" text
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"language" text DEFAULT 'hi' NOT NULL,
	"org_path" text[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"client_id" text PRIMARY KEY NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"supersedes" text,
	"beneficiary_id" text NOT NULL,
	"asha_user_id" text NOT NULL,
	"visit_type" text NOT NULL,
	"fields" jsonb NOT NULL,
	"transcript_ref" text,
	"confidence" real,
	"recorded_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"danger_codes" text[] DEFAULT '{}' NOT NULL,
	"org_path" text[] NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "alerts_visit_idx" ON "alerts" USING btree ("visit_client_id");--> statement-breakpoint
CREATE INDEX "audit_at_idx" ON "audit_logs" USING btree ("at");--> statement-breakpoint
CREATE INDEX "beneficiaries_asha_idx" ON "beneficiaries" USING btree ("asha_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "incentive_visit_task_idx" ON "incentive_tasks" USING btree ("visit_client_id","task_type");--> statement-breakpoint
CREATE INDEX "visits_beneficiary_idx" ON "visits" USING btree ("beneficiary_id","recorded_at");--> statement-breakpoint
CREATE INDEX "visits_asha_idx" ON "visits" USING btree ("asha_user_id","recorded_at");