-- Database-level integrity rules that CHECK constraints cannot express.
-- These protect financial and audit records even if application code has a bug.

-- 1. Append-only tables: audit trail and order status history can never be edited or removed.
CREATE OR REPLACE FUNCTION gh_forbid_modification() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: table is append-only', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION gh_forbid_modification();
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION gh_forbid_modification();
--> statement-breakpoint
CREATE TRIGGER order_status_history_append_only
  BEFORE UPDATE OR DELETE ON order_status_history
  FOR EACH ROW EXECUTE FUNCTION gh_forbid_modification();
--> statement-breakpoint
CREATE TRIGGER order_status_history_no_truncate
  BEFORE TRUNCATE ON order_status_history
  FOR EACH STATEMENT EXECUTE FUNCTION gh_forbid_modification();
--> statement-breakpoint

-- 2. Financial records are never deleted (cancel or refund instead).
CREATE TRIGGER orders_no_delete
  BEFORE DELETE ON orders
  FOR EACH ROW EXECUTE FUNCTION gh_forbid_modification();
--> statement-breakpoint
CREATE TRIGGER order_items_no_delete
  BEFORE DELETE ON order_items
  FOR EACH ROW EXECUTE FUNCTION gh_forbid_modification();
--> statement-breakpoint
CREATE TRIGGER payments_no_delete
  BEFORE DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION gh_forbid_modification();
--> statement-breakpoint
CREATE TRIGGER refunds_no_delete
  BEFORE DELETE ON refunds
  FOR EACH ROW EXECUTE FUNCTION gh_forbid_modification();
--> statement-breakpoint
CREATE TRIGGER cod_collections_no_delete
  BEFORE DELETE ON cod_collections
  FOR EACH ROW EXECUTE FUNCTION gh_forbid_modification();
--> statement-breakpoint

-- 3. Refunds: only against a captured payment of the same order, and the sum of
--    refunds that are not failed/rejected may never exceed the captured amount.
--    The payment row is locked so two concurrent refunds cannot both pass.
CREATE OR REPLACE FUNCTION gh_refunds_within_captured() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  p_amount bigint;
  p_status payment_status;
  p_order uuid;
  already bigint;
BEGIN
  SELECT amount_paisa, status, order_id INTO p_amount, p_status, p_order
    FROM payments WHERE id = NEW.payment_id FOR UPDATE;

  IF p_order IS DISTINCT FROM NEW.order_id THEN
    RAISE EXCEPTION 'refund order_id does not match payment order_id' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IN ('failed', 'rejected') THEN
    RETURN NEW;
  END IF;

  IF p_status NOT IN ('succeeded', 'partially_refunded', 'refunded') THEN
    RAISE EXCEPTION 'cannot refund a payment with status %', p_status USING ERRCODE = 'check_violation';
  END IF;

  SELECT coalesce(sum(amount_paisa), 0) INTO already
    FROM refunds
   WHERE payment_id = NEW.payment_id
     AND id <> NEW.id
     AND status NOT IN ('failed', 'rejected');

  IF already + NEW.amount_paisa > p_amount THEN
    RAISE EXCEPTION 'refunds (% + %) exceed captured amount %', already, NEW.amount_paisa, p_amount
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER refunds_within_captured
  BEFORE INSERT OR UPDATE OF amount_paisa, status, payment_id, order_id ON refunds
  FOR EACH ROW EXECUTE FUNCTION gh_refunds_within_captured();
--> statement-breakpoint

-- 4. Category depth must be parent depth + 1 (tree max depth 3 is a CHECK constraint).
CREATE OR REPLACE FUNCTION gh_category_depth() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_depth smallint;
BEGIN
  IF NEW.parent_id IS NULL THEN
    NEW.depth := 1;
  ELSE
    IF NEW.parent_id = NEW.id THEN
      RAISE EXCEPTION 'category cannot be its own parent' USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM categories WHERE parent_id = NEW.id) THEN
      RAISE EXCEPTION 'move or remove sub-categories before changing this category''s parent'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT depth INTO parent_depth FROM categories WHERE id = NEW.parent_id;
    NEW.depth := parent_depth + 1;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER categories_depth
  BEFORE INSERT OR UPDATE OF parent_id ON categories
  FOR EACH ROW EXECUTE FUNCTION gh_category_depth();
