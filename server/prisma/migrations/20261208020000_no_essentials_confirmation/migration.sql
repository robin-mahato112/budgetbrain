BEGIN;
ALTER TABLE "User" ADD COLUMN "noEssentialsConfirmed" BOOLEAN NOT NULL DEFAULT FALSE;
DROP TRIGGER plan_change_user ON "User";
CREATE TRIGGER plan_change_user AFTER UPDATE ON "User" FOR EACH ROW
EXECUTE FUNCTION record_plan_change('plan','Payday plan','',
  'baseCurrency','nextPayday','paydayConfirmed','currentBalance','expectedIncome','incomeFrequency',
  'safetyBuffer','lastPayday','lastActualIncome','incomeVaries','balanceUpdatedAt','holidayPaydayRule','noEssentialsConfirmed');

-- Lock even when false, so a concurrent confirmation cannot race a bill insert.
CREATE FUNCTION clear_no_essentials_confirmation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "User" WHERE id = NEW."userId" FOR NO KEY UPDATE;
  UPDATE "User" SET "noEssentialsConfirmed" = FALSE, "updatedAt" = statement_timestamp()
    WHERE id = NEW."userId" AND "noEssentialsConfirmed";
  RETURN NULL;
END;
$$;
CREATE TRIGGER clear_confirmation_for_cost AFTER INSERT OR UPDATE OF enabled, classification ON "ProtectedCost"
FOR EACH ROW WHEN (NEW.enabled AND NEW.classification <> 'OPTIONAL')
EXECUTE FUNCTION clear_no_essentials_confirmation();
CREATE TRIGGER clear_confirmation_for_recurring AFTER INSERT OR UPDATE OF "protectionStatus" ON "RecurringTransactionPattern"
FOR EACH ROW WHEN (NEW."protectionStatus" = 'PROTECTED') EXECUTE FUNCTION clear_no_essentials_confirmation();
CREATE TRIGGER clear_confirmation_for_debt AFTER INSERT OR UPDATE OF "minimumPayment" ON "Debt"
FOR EACH ROW WHEN (NEW."minimumPayment" > 0) EXECUTE FUNCTION clear_no_essentials_confirmation();
COMMIT;
