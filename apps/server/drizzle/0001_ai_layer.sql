CREATE TABLE "model_registry" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"adapter" text NOT NULL,
	"runs_on" text NOT NULL,
	"capability" text NOT NULL,
	"languages" text[] NOT NULL,
	"base_url" text,
	"model_id" text,
	"cost_per_unit" real,
	"timeout_ms" integer NOT NULL,
	"data_leaves_infrastructure" boolean NOT NULL,
	"requires_key" boolean DEFAULT false NOT NULL,
	"works_offline" boolean DEFAULT false NOT NULL,
	"keyless" boolean DEFAULT false NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"health" text DEFAULT 'unknown' NOT NULL,
	"health_checked_at" timestamp with time zone,
	"recent_latency_ms" real
);
--> statement-breakpoint
CREATE TABLE "provider_budgets" (
	"model_id" text PRIMARY KEY NOT NULL,
	"cap_per_day" real NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_keys" (
	"model_id" text PRIMARY KEY NOT NULL,
	"ciphertext" text NOT NULL,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "provider_usage" (
	"id" text PRIMARY KEY NOT NULL,
	"model_id" text NOT NULL,
	"capability" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"latency_ms" integer NOT NULL,
	"success" boolean NOT NULL,
	"audio_seconds" real,
	"tokens" integer,
	"estimated_cost" real,
	"error_code" text
);
--> statement-breakpoint
CREATE TABLE "routing_decisions" (
	"id" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"capability" text NOT NULL,
	"intent" text NOT NULL,
	"preset" text NOT NULL,
	"primary_model" text,
	"fallbacks" text[] DEFAULT '{}' NOT NULL,
	"rule_id" text,
	"reason" text NOT NULL,
	"rejected" jsonb NOT NULL,
	"attempts" jsonb
);
--> statement-breakpoint
CREATE TABLE "routing_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"capability" text NOT NULL,
	"priority" integer NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"presets" text[],
	"conditions" jsonb NOT NULL,
	"primary_model" text NOT NULL,
	"fallbacks" text[] DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE INDEX "usage_model_at_idx" ON "provider_usage" USING btree ("model_id","at");--> statement-breakpoint
CREATE INDEX "decisions_at_idx" ON "routing_decisions" USING btree ("at");