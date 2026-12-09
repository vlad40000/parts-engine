CREATE TABLE "product_research_observations" (
  "evidence_hash" text PRIMARY KEY NOT NULL,
  "mpn_key" text NOT NULL,
  "mpn_display" text NOT NULL,
  "origin_machine_no" text NOT NULL,
  "window_end" date NOT NULL,
  "observed_at" timestamp with time zone NOT NULL,
  "observation" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "product_research_hash_valid" CHECK ("evidence_hash" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "product_research_mpn_valid" CHECK ("mpn_key" ~ '^[A-Z0-9]{1,80}$' AND "mpn_key" = regexp_replace(upper("mpn_display"), '[^A-Z0-9]', '', 'g')),
  CONSTRAINT "product_research_observation_valid" CHECK (jsonb_typeof("observation") = 'object' AND "observation"->>'source' IS NOT DISTINCT FROM 'ebay_product_research_manual' AND "observation"->>'mpn' IS NOT DISTINCT FROM "mpn_display" AND "observation"->>'windowEnd' IS NOT DISTINCT FROM "window_end"::text)
);
--> statement-breakpoint
CREATE INDEX "product_research_mpn_window_idx" ON "product_research_observations" ("mpn_key","window_end","observed_at");
