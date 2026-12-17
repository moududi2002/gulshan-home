CREATE TYPE "public"."rider_earning_status" AS ENUM('pending', 'approved', 'paid', 'voided');--> statement-breakpoint
CREATE TABLE "rider_earnings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"assignment_id" uuid NOT NULL,
	"rider_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"pay_rule_id" uuid NOT NULL,
	"distance_m" integer,
	"base_paisa" bigint NOT NULL,
	"distance_paisa" bigint DEFAULT 0 NOT NULL,
	"peak_paisa" bigint DEFAULT 0 NOT NULL,
	"bonus_paisa" bigint DEFAULT 0 NOT NULL,
	"total_paisa" bigint NOT NULL,
	"status" "rider_earning_status" DEFAULT 'pending' NOT NULL,
	"breakdown" jsonb NOT NULL,
	"approved_by" uuid,
	"paid_at" timestamp with time zone,
	"void_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rider_earnings_total" CHECK ("rider_earnings"."total_paisa" = "rider_earnings"."base_paisa" + "rider_earnings"."distance_paisa" + "rider_earnings"."peak_paisa" + "rider_earnings"."bonus_paisa"),
	CONSTRAINT "rider_earnings_nonneg" CHECK ("rider_earnings"."base_paisa" >= 0 and "rider_earnings"."distance_paisa" >= 0 and "rider_earnings"."peak_paisa" >= 0 and "rider_earnings"."bonus_paisa" >= 0),
	CONSTRAINT "rider_earnings_void_reason" CHECK ("rider_earnings"."status" <> 'voided' or "rider_earnings"."void_reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "refund_policies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"supersedes_id" uuid,
	"approval_threshold_paisa" bigint NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"effective_to" timestamp with time zone,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refund_policies_window" CHECK ("refund_policies"."effective_to" is null or "refund_policies"."effective_to" >= "refund_policies"."effective_from"),
	CONSTRAINT "refund_policies_threshold" CHECK ("refund_policies"."approval_threshold_paisa" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rider_pay_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"zone_id" uuid,
	"supersedes_id" uuid,
	"base_per_delivery_paisa" bigint NOT NULL,
	"distance_included_m" integer DEFAULT 0 NOT NULL,
	"distance_rate_per_km_paisa" bigint DEFAULT 0 NOT NULL,
	"peak_windows" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"peak_bonus_paisa" bigint DEFAULT 0 NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"effective_to" timestamp with time zone,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rider_pay_rules_window" CHECK ("rider_pay_rules"."effective_to" is null or "rider_pay_rules"."effective_to" >= "rider_pay_rules"."effective_from"),
	CONSTRAINT "rider_pay_rules_amounts" CHECK ("rider_pay_rules"."base_per_delivery_paisa" >= 0 and "rider_pay_rules"."distance_included_m" >= 0
        and "rider_pay_rules"."distance_rate_per_km_paisa" >= 0 and "rider_pay_rules"."peak_bonus_paisa" >= 0)
);
--> statement-breakpoint
CREATE TABLE "zone_pricing_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"zone_id" uuid NOT NULL,
	"supersedes_id" uuid,
	"delivery_fee_paisa" bigint NOT NULL,
	"free_delivery_min_subtotal_paisa" bigint,
	"small_order_below_subtotal_paisa" bigint,
	"small_order_fee_paisa" bigint DEFAULT 0 NOT NULL,
	"min_order_subtotal_paisa" bigint DEFAULT 0 NOT NULL,
	"cod_max_order_total_paisa" bigint,
	"effective_from" timestamp with time zone NOT NULL,
	"effective_to" timestamp with time zone,
	"reason" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "zone_pricing_rules_window" CHECK ("zone_pricing_rules"."effective_to" is null or "zone_pricing_rules"."effective_to" >= "zone_pricing_rules"."effective_from"),
	CONSTRAINT "zone_pricing_rules_amounts" CHECK ("zone_pricing_rules"."delivery_fee_paisa" >= 0 and "zone_pricing_rules"."small_order_fee_paisa" >= 0 and "zone_pricing_rules"."min_order_subtotal_paisa" >= 0
        and ("zone_pricing_rules"."free_delivery_min_subtotal_paisa" is null or "zone_pricing_rules"."free_delivery_min_subtotal_paisa" >= 0)
        and ("zone_pricing_rules"."small_order_below_subtotal_paisa" is null or "zone_pricing_rules"."small_order_below_subtotal_paisa" > 0)
        and ("zone_pricing_rules"."cod_max_order_total_paisa" is null or "zone_pricing_rules"."cod_max_order_total_paisa" > 0))
);
--> statement-breakpoint
ALTER TABLE "service_zones" DROP CONSTRAINT "service_zones_fees_nonneg";--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "zone_pricing_rule_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pricing_snapshot" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "refund_policy_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "approval_threshold_paisa" bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "requires_approval" boolean NOT NULL;--> statement-breakpoint
ALTER TABLE "delivery_assignments" ADD COLUMN "distance_m" integer;--> statement-breakpoint
ALTER TABLE "rider_earnings" ADD CONSTRAINT "rider_earnings_assignment_id_delivery_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."delivery_assignments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_earnings" ADD CONSTRAINT "rider_earnings_rider_id_delivery_personnel_user_id_fk" FOREIGN KEY ("rider_id") REFERENCES "public"."delivery_personnel"("user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_earnings" ADD CONSTRAINT "rider_earnings_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_earnings" ADD CONSTRAINT "rider_earnings_pay_rule_id_rider_pay_rules_id_fk" FOREIGN KEY ("pay_rule_id") REFERENCES "public"."rider_pay_rules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_earnings" ADD CONSTRAINT "rider_earnings_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_policies" ADD CONSTRAINT "refund_policies_supersedes_id_refund_policies_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."refund_policies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_policies" ADD CONSTRAINT "refund_policies_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_pay_rules" ADD CONSTRAINT "rider_pay_rules_zone_id_service_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."service_zones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_pay_rules" ADD CONSTRAINT "rider_pay_rules_supersedes_id_rider_pay_rules_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."rider_pay_rules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rider_pay_rules" ADD CONSTRAINT "rider_pay_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_pricing_rules" ADD CONSTRAINT "zone_pricing_rules_zone_id_service_zones_id_fk" FOREIGN KEY ("zone_id") REFERENCES "public"."service_zones"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_pricing_rules" ADD CONSTRAINT "zone_pricing_rules_supersedes_id_zone_pricing_rules_id_fk" FOREIGN KEY ("supersedes_id") REFERENCES "public"."zone_pricing_rules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zone_pricing_rules" ADD CONSTRAINT "zone_pricing_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rider_earnings_assignment_uq" ON "rider_earnings" USING btree ("assignment_id");--> statement-breakpoint
CREATE INDEX "rider_earnings_rider_created_idx" ON "rider_earnings" USING btree ("rider_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "refund_policies_from_idx" ON "refund_policies" USING btree ("effective_from" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "rider_pay_rules_zone_from_idx" ON "rider_pay_rules" USING btree ("zone_id","effective_from" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "zone_pricing_rules_zone_from_idx" ON "zone_pricing_rules" USING btree ("zone_id","effective_from" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_zone_pricing_rule_id_zone_pricing_rules_id_fk" FOREIGN KEY ("zone_pricing_rule_id") REFERENCES "public"."zone_pricing_rules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_refund_policy_id_refund_policies_id_fk" FOREIGN KEY ("refund_policy_id") REFERENCES "public"."refund_policies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_zones" DROP COLUMN "base_delivery_fee_paisa";--> statement-breakpoint
ALTER TABLE "service_zones" DROP COLUMN "free_delivery_threshold_paisa";--> statement-breakpoint
ALTER TABLE "service_zones" DROP COLUMN "small_order_threshold_paisa";--> statement-breakpoint
ALTER TABLE "service_zones" DROP COLUMN "small_order_fee_paisa";--> statement-breakpoint
ALTER TABLE "service_zones" DROP COLUMN "min_order_paisa";--> statement-breakpoint
ALTER TABLE "service_zones" DROP COLUMN "cod_limit_paisa";--> statement-breakpoint
ALTER TABLE "delivery_assignments" DROP COLUMN "earning_paisa";--> statement-breakpoint
ALTER TABLE "delivery_personnel" DROP COLUMN "per_delivery_rate_paisa";--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_requires_approval_consistent" CHECK ("refunds"."requires_approval" = ("refunds"."amount_paisa" > "refunds"."approval_threshold_paisa"));--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_approved_before_processing" CHECK (not "refunds"."requires_approval" or "refunds"."status" in ('requested', 'rejected')
        or ("refunds"."approved_by" is not null and "refunds"."approved_at" is not null));