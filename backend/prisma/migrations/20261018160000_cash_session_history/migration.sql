ALTER TABLE "cash_sessions"
  ADD COLUMN "closed_cash_in" DECIMAL(10,2),
  ADD COLUMN "closed_cash_out" DECIMAL(10,2),
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reopened_by_user_id" TEXT;

CREATE TABLE "cash_session_events" (
  "id" BIGSERIAL PRIMARY KEY,
  "club_id" TEXT NOT NULL,
  "business_date" TEXT NOT NULL,
  "session_id" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('CLOSE', 'REOPEN')),
  "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "operator_id" TEXT,
  "operator_name" TEXT,
  "note" TEXT,
  "opening_float" DECIMAL(10,2) NOT NULL,
  "cash_in" DECIMAL(10,2),
  "cash_out" DECIMAL(10,2),
  "expected_cash" DECIMAL(10,2),
  "counted_cash" DECIMAL(10,2),
  "snapshot_complete" BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX "cash_session_events_club_id_business_date_id_idx"
  ON "cash_session_events"("club_id", "business_date", "id");

-- Seulement les valeurs réellement conservées : les flux anciens restent inconnus.
INSERT INTO "cash_session_events" (
  "club_id", "business_date", "session_id", "kind", "occurred_at", "operator_id",
  "note", "opening_float", "expected_cash", "counted_cash", "snapshot_complete"
)
SELECT "club_id", "business_date", "id", 'CLOSE', "closed_at", "closed_by_user_id",
  "note", "opening_float", "expected_cash", "counted_cash", false
FROM "cash_sessions" WHERE "closed_at" IS NOT NULL;

CREATE FUNCTION reject_cash_session_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'cash_session_events is append-only';
END;
$$;
CREATE TRIGGER cash_session_events_immutable
BEFORE UPDATE OR DELETE ON "cash_session_events"
FOR EACH ROW EXECUTE FUNCTION reject_cash_session_event_mutation();
