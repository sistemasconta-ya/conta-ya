-- AlterTable
ALTER TABLE "professional_profiles" ADD COLUMN IF NOT EXISTS "usesGlobalRate" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE IF NOT EXISTS "platform_settings" (
    "id" TEXT NOT NULL,
    "defaultSessionRate" DECIMAL(10,2) NOT NULL DEFAULT 30000,
    "platformFeePercentage" DECIMAL(5,2) NOT NULL DEFAULT 30,
    "updatedByProfileId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_settings_pkey" PRIMARY KEY ("id")
);
