BEGIN;

CREATE TABLE "PlanChange" (
  "id" SERIAL PRIMARY KEY,
  "userId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "entity" VARCHAR(24) NOT NULL,
  "entityId" UUID NOT NULL,
  "label" VARCHAR(120) NOT NULL,
  "operation" VARCHAR(8) NOT NULL,
  "changes" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "PlanChange_userId_id_idx" ON "PlanChange"("userId", "id");

-- Database triggers also cover bulk imports, demo syncs and concurrent saves.
-- Only the fields explicitly listed on each trigger can enter the history.
CREATE FUNCTION record_plan_change() RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  before_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) ELSE '{}'::jsonb END;
  after_row jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) ELSE '{}'::jsonb END;
  row_info jsonb := CASE WHEN TG_OP = 'DELETE' THEN before_row ELSE after_row END;
  owner_id uuid;
  delta jsonb;
  title text;
BEGIN
  IF TG_TABLE_NAME = 'User' THEN
    owner_id := (row_info ->> 'id')::uuid;
  ELSE
    owner_id := (row_info ->> 'userId')::uuid;
  END IF;
  -- Account deletion cascades through its sources and its history in the same statement.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM "User" WHERE "id" = owner_id) THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_object_agg(field, jsonb_build_object('before', before_row -> field, 'after', after_row -> field))
    INTO delta FROM unnest(TG_ARGV[3:]) AS field
   WHERE nullif(before_row -> field, 'null'::jsonb) IS DISTINCT FROM nullif(after_row -> field, 'null'::jsonb);
  IF delta IS NULL THEN RETURN NULL; END IF;

  title := coalesce(row_info ->> TG_ARGV[2], TG_ARGV[1]);
  IF TG_TABLE_NAME = 'User' AND delta ? 'lastPayday' AND after_row ->> 'lastActualIncome' IS NOT NULL THEN
    title := 'Payday check-in';
  END IF;
  INSERT INTO "PlanChange" ("userId","entity","entityId","label","operation","changes")
    VALUES (owner_id, TG_ARGV[0], (row_info ->> 'id')::uuid, title, TG_OP, delta);
  RETURN NULL;
END;
$$;

CREATE TRIGGER plan_change_user AFTER UPDATE ON "User" FOR EACH ROW
EXECUTE FUNCTION record_plan_change('plan','Payday plan','',
  'baseCurrency','nextPayday','paydayConfirmed','currentBalance','expectedIncome','incomeFrequency',
  'safetyBuffer','lastPayday','lastActualIncome','incomeVaries','balanceUpdatedAt','holidayPaydayRule');
CREATE TRIGGER plan_change_cost AFTER INSERT OR UPDATE OR DELETE ON "ProtectedCost" FOR EACH ROW
EXECUTE FUNCTION record_plan_change('bill','Protected bill','name','name','amount','currency','category',
  'classification','frequency','nextDueDate','enabled','recurringPatternId');
CREATE TRIGGER plan_change_pattern AFTER INSERT OR UPDATE OR DELETE ON "RecurringTransactionPattern" FOR EACH ROW
EXECUTE FUNCTION record_plan_change('recurring','Recurring payment','description','description','amount','currency',
  'cadence','nextExpectedAt','protectionStatus');
CREATE TRIGGER plan_change_debt AFTER INSERT OR UPDATE OR DELETE ON "Debt" FOR EACH ROW
EXECUTE FUNCTION record_plan_change('debt','Debt minimum','name','name','minimumPayment');
CREATE TRIGGER plan_snapshot_added AFTER INSERT ON "Transaction" FOR EACH ROW WHEN (NEW."source" = 'demo_balance')
EXECUTE FUNCTION record_plan_change('demo_balance','Demo balance','','amount','currency','deletedAt','source');
CREATE TRIGGER plan_snapshot_updated AFTER UPDATE ON "Transaction" FOR EACH ROW
WHEN (OLD."source" = 'demo_balance' OR NEW."source" = 'demo_balance')
EXECUTE FUNCTION record_plan_change('demo_balance','Demo balance','','amount','currency','deletedAt','source');
CREATE TRIGGER plan_snapshot_removed AFTER DELETE ON "Transaction" FOR EACH ROW WHEN (OLD."source" = 'demo_balance')
EXECUTE FUNCTION record_plan_change('demo_balance','Demo balance','','amount','currency','deletedAt','source');

COMMIT;
