ALTER TYPE "public"."payment_method" ADD VALUE 'paystation';--> statement-breakpoint
-- Owner decision 2026-12-18: PayStation is the online gateway (it carries bKash, Nagad, cards).
-- Only the untouched launch default is changed; an admin-edited value is left alone.
UPDATE "system_settings"
   SET "value" = jsonb_set("value", '{enabledMethods}', '["cod", "paystation"]'::jsonb)
                 || '{"gatewayChargePaidBy": "merchant"}'::jsonb
 WHERE "key" = 'payments' AND "value"->'enabledMethods' = '["cod", "bkash"]'::jsonb;
