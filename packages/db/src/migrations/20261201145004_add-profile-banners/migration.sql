CREATE TABLE "profile_banner" (
	"created_at" timestamp NOT NULL,
	"data" bytea NOT NULL,
	"extension" text NOT NULL,
	"height" integer,
	"id" serial PRIMARY KEY,
	"mime_type" text NOT NULL,
	"name" text NOT NULL,
	"public_id" text NOT NULL UNIQUE,
	"size_bytes" integer NOT NULL,
	"user_id" text NOT NULL,
	"width" integer
);
--> statement-breakpoint
CREATE INDEX "profile_banner_user_id_idx" ON "profile_banner" ("user_id");--> statement-breakpoint
CREATE INDEX "profile_banner_created_at_idx" ON "profile_banner" ("created_at");--> statement-breakpoint
ALTER TABLE "profile_banner" ADD CONSTRAINT "profile_banner_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;