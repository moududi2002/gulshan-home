-- Guards for versioned financial configuration (see src/server/db/schema/finance.ts).

CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint

-- 1. No two versions of the same scope are valid at the same moment.
ALTER TABLE zone_pricing_rules ADD CONSTRAINT zone_pricing_rules_no_overlap
  EXCLUDE USING gist (zone_id WITH =, tstzrange(effective_from, effective_to, '[)') WITH &&);
--> statement-breakpoint
ALTER TABLE rider_pay_rules ADD CONSTRAINT rider_pay_rules_no_overlap
  EXCLUDE USING gist (
    coalesce(zone_id, '00000000-0000-0000-0000-000000000000'::uuid) WITH =,
    tstzrange(effective_from, effective_to, '[)') WITH &&
  );
--> statement-breakpoint
ALTER TABLE refund_policies ADD CONSTRAINT refund_policies_no_overlap
  EXCLUDE USING gist (tstzrange(effective_from, effective_to, '[)') WITH &&);
--> statement-breakpoint

-- 2. Versions are history: never deleted, values never edited. Only effective_to may move,
--    and only while it is still in the future (close a version, or cancel a scheduled one).
CREATE OR REPLACE FUNCTION gh_config_version_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'configuration versions cannot be deleted' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (to_jsonb(NEW) - 'effective_to') IS DISTINCT FROM (to_jsonb(OLD) - 'effective_to') THEN
    RAISE EXCEPTION 'configuration values cannot be edited; schedule a new version instead'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW.effective_to IS DISTINCT FROM OLD.effective_to THEN
    IF OLD.effective_to IS NOT NULL AND OLD.effective_to <= now() THEN
      RAISE EXCEPTION 'a version that has already ended cannot be changed'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.effective_to IS NOT NULL AND NEW.effective_to < now() - interval '1 minute'
       AND NEW.effective_to > NEW.effective_from THEN
      RAISE EXCEPTION 'effective_to cannot be moved into the past'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.effective_to IS NOT NULL AND NEW.effective_to = NEW.effective_from
       AND NEW.effective_from <= now() THEN
      RAISE EXCEPTION 'only a version that has not started yet can be cancelled'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER zone_pricing_rules_guard BEFORE UPDATE OR DELETE ON zone_pricing_rules
  FOR EACH ROW EXECUTE FUNCTION gh_config_version_guard();
--> statement-breakpoint
CREATE TRIGGER rider_pay_rules_guard BEFORE UPDATE OR DELETE ON rider_pay_rules
  FOR EACH ROW EXECUTE FUNCTION gh_config_version_guard();
--> statement-breakpoint
CREATE TRIGGER refund_policies_guard BEFORE UPDATE OR DELETE ON refund_policies
  FOR EACH ROW EXECUTE FUNCTION gh_config_version_guard();
--> statement-breakpoint

-- 3. An order's pricing configuration snapshot is frozen at checkout.
CREATE OR REPLACE FUNCTION gh_orders_pricing_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pricing_snapshot IS DISTINCT FROM OLD.pricing_snapshot
     OR NEW.zone_pricing_rule_id IS DISTINCT FROM OLD.zone_pricing_rule_id THEN
    RAISE EXCEPTION 'order pricing snapshot is immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER orders_pricing_immutable BEFORE UPDATE OF pricing_snapshot, zone_pricing_rule_id ON orders
  FOR EACH ROW EXECUTE FUNCTION gh_orders_pricing_immutable();
--> statement-breakpoint

-- 4. Rider earnings exist only for delivered assignments of that rider and order,
--    their amounts never change after creation, and they are never deleted.
CREATE OR REPLACE FUNCTION gh_rider_earnings_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  a record;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'rider earnings cannot be deleted; void them instead' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT status, rider_id, order_id INTO a FROM delivery_assignments WHERE id = NEW.assignment_id;
    IF a.status IS DISTINCT FROM 'delivered' THEN
      RAISE EXCEPTION 'earnings are only for delivered assignments (status %)', a.status
        USING ERRCODE = 'check_violation';
    END IF;
    IF a.rider_id <> NEW.rider_id OR a.order_id <> NEW.order_id THEN
      RAISE EXCEPTION 'earning rider/order does not match the assignment' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status','approved_by','paid_at','void_reason','updated_at'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','approved_by','paid_at','void_reason','updated_at']) THEN
    RAISE EXCEPTION 'earning amounts cannot be edited' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER rider_earnings_guard BEFORE INSERT OR UPDATE OR DELETE ON rider_earnings
  FOR EACH ROW EXECUTE FUNCTION gh_rider_earnings_guard();
--> statement-breakpoint

-- 5. The refund threshold moved from system_settings to the versioned refund_policies table.
DELETE FROM system_settings WHERE key = 'refunds';
