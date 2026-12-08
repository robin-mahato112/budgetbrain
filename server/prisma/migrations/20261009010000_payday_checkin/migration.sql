-- Existing snapshots deliberately keep an unknown age until explicitly reconciled.
ALTER TABLE "User"
  ADD COLUMN "balanceUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "lastPayday" DATE,
  ADD COLUMN "lastActualIncome" DECIMAL(12,2),
  ADD COLUMN "incomeVaries" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "onboardingCompletedAt" TIMESTAMP(3);
