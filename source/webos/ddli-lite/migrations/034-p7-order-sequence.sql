BEGIN;

-- The provider's own ordering per order. Stored so a late event can be compared
-- against the last one that was applied, not against the state name alone.
ALTER TABLE aitab_lite.commerce_orders
  ADD COLUMN IF NOT EXISTS event_sequence bigint NOT NULL DEFAULT 0;

COMMIT;
