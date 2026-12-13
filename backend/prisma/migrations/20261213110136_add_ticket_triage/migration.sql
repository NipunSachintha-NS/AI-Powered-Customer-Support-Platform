-- CreateEnum
CREATE TYPE "TicketCategory" AS ENUM ('BILLING', 'ACCOUNT', 'TECHNICAL', 'SHIPPING', 'FEEDBACK', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TicketEventType" ADD VALUE 'CATEGORY_CHANGED';
ALTER TYPE "TicketEventType" ADD VALUE 'TRIAGED';

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "category" "TicketCategory";

-- CreateTable
CREATE TABLE "ticket_triages" (
    "ticket_id" UUID NOT NULL,
    "category" "TicketCategory" NOT NULL,
    "priority" "TicketPriority" NOT NULL,
    "team_id" UUID,
    "summary" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "applied_category" BOOLEAN NOT NULL,
    "applied_priority" BOOLEAN NOT NULL,
    "applied_team" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_triages_pkey" PRIMARY KEY ("ticket_id")
);

-- CreateIndex
CREATE INDEX "ticket_triages_team_id_idx" ON "ticket_triages"("team_id");

-- CreateIndex
CREATE INDEX "tickets_organization_id_category_id_idx" ON "tickets"("organization_id", "category", "id");

-- AddForeignKey
ALTER TABLE "ticket_triages" ADD CONSTRAINT "ticket_triages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_triages" ADD CONSTRAINT "ticket_triages_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;
