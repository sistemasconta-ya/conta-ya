-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "TransactionType" AS ENUM ('INITIAL', 'EXTENSION');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- AlterTable appointments
ALTER TABLE "appointments"
ADD COLUMN IF NOT EXISTS "endsAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "extensionCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "extensionPendingUntil" TIMESTAMP(3);

-- AlterTable transactions (permitir múltiples transacciones INITIAL + EXTENSION por cita)
DROP INDEX IF EXISTS "transactions_appointmentId_key";

ALTER TABLE "transactions"
ADD COLUMN IF NOT EXISTS "type" "TransactionType" NOT NULL DEFAULT 'INITIAL';

CREATE INDEX IF NOT EXISTS "transactions_appointmentId_idx" ON "transactions"("appointmentId");
CREATE INDEX IF NOT EXISTS "transactions_gatewayPaymentId_idx" ON "transactions"("gatewayPaymentId");
