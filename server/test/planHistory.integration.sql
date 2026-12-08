-- Execute with psql -v ON_ERROR_STOP=1 against the disposable migrated test DB.
BEGIN;
DO $test$
DECLARE
  uid uuid := gen_random_uuid();
  bill uuid := gen_random_uuid();
  pattern uuid := gen_random_uuid();
  debt uuid := gen_random_uuid();
  snapshot uuid := gen_random_uuid();
  event_count integer;
BEGIN
  INSERT INTO "User" ("id", "name", "email", "passwordHash", "updatedAt")
    VALUES (uid, 'History test', uid::text || '@example.test', 'test-only', now());
  UPDATE "User" SET "currentBalance" = 812.23, "passwordHash" = 'test-private' WHERE id = uid;
  IF NOT EXISTS (SELECT 1 FROM "PlanChange" WHERE "userId" = uid AND
      changes = '{"currentBalance":{"before":null,"after":812.23}}'::jsonb) THEN
    RAISE EXCEPTION 'Balance history missing or includes private data';
  END IF;
  UPDATE "User" SET "currentBalance" = 812.23, name = 'New name' WHERE id = uid;
  UPDATE "User" SET "noEssentialsConfirmed" = true WHERE id = uid;
  INSERT INTO "ProtectedCost" (id, "userId", name, amount, category, "nextDueDate", "updatedAt")
    VALUES (bill, uid, 'Rent', 312.19, 'HOUSING', CURRENT_DATE, now());
  IF (SELECT "noEssentialsConfirmed" FROM "User" WHERE id = uid)
     OR NOT EXISTS (SELECT 1 FROM "PlanChange" WHERE "userId" = uid
                    AND changes = '{"noEssentialsConfirmed":{"before":true,"after":false}}'::jsonb)
     THEN RAISE EXCEPTION 'Active bill failed to clear and log the no-bills declaration'; END IF;
  UPDATE "ProtectedCost" SET enabled = false WHERE id = bill;
  DELETE FROM "ProtectedCost" WHERE id = bill;
  INSERT INTO "RecurringTransactionPattern" (id, "userId", "merchantKey", description, amount, cadence, "nextExpectedAt", confidence, "updatedAt")
    VALUES (pattern, uid, 'test', 'Phone', 49.19, 'MONTHLY', CURRENT_DATE, 1, now());
  UPDATE "RecurringTransactionPattern" SET "protectionStatus" = 'PROTECTED' WHERE id = pattern;
  INSERT INTO "Debt" (id, "userId", name, balance, "minimumPayment", "annualRate", "updatedAt")
    VALUES (debt, uid, 'Min due', 234.21, 29.99, 0, now());
  INSERT INTO "Transaction" (id, "userId", merchant, amount, category, type, "occurredAt", source, "updatedAt")
    VALUES (snapshot, uid, 'Sample balance', 847.13, 'Balance', 'SAVING', now(), 'demo_balance', now());
  UPDATE "Transaction" SET "deletedAt" = now() WHERE id = snapshot;

  SELECT count(*) INTO event_count FROM "PlanChange" WHERE "userId" = uid;
  IF event_count <> 11 THEN RAISE EXCEPTION 'Expected 11 history entries, found %', event_count; END IF;
  IF NOT EXISTS (SELECT 1 FROM "PlanChange" WHERE "entityId" = bill AND changes = '{"enabled":{"before":true,"after":false}}'::jsonb)
     THEN RAISE EXCEPTION 'Paused bill history missing'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "PlanChange" WHERE "entityId" = snapshot AND changes ? 'deletedAt')
     THEN RAISE EXCEPTION 'Removed snapshot history missing'; END IF;
  BEGIN
    UPDATE "User" SET "safetyBuffer" = 81.22 WHERE id = uid;
    RAISE EXCEPTION USING ERRCODE = 'P0999';
  EXCEPTION WHEN SQLSTATE 'P0999' THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM "PlanChange" WHERE "userId" = uid AND changes ? 'safetyBuffer')
     THEN RAISE EXCEPTION 'Rolled-back edit left a history entry'; END IF;
  DELETE FROM "User" WHERE id = uid;
  IF EXISTS (SELECT 1 FROM "PlanChange" WHERE "userId" = uid)
     THEN RAISE EXCEPTION 'Account deletion retained audit data'; END IF;
END $test$;
ROLLBACK;
