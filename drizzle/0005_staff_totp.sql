ALTER TYPE "public"."otp_purpose" ADD VALUE 'staff_login';--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "totp_last_step" bigint;