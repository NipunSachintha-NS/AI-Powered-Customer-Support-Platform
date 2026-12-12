-- DropForeignKey
ALTER TABLE "ticket_messages" DROP CONSTRAINT "ticket_messages_author_id_fkey";

-- DropIndex
DROP INDEX "tickets_customer_id_idx";

-- DropIndex
DROP INDEX "tickets_organization_id_assignee_id_idx";

-- DropIndex
DROP INDEX "tickets_organization_id_status_idx";

-- AlterTable
ALTER TABLE "ticket_messages" ALTER COLUMN "author_id" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "ticket_events_actor_id_idx" ON "ticket_events"("actor_id");

-- CreateIndex
CREATE INDEX "ticket_messages_author_id_idx" ON "ticket_messages"("author_id");

-- CreateIndex
CREATE INDEX "tickets_organization_id_id_idx" ON "tickets"("organization_id", "id");

-- CreateIndex
CREATE INDEX "tickets_organization_id_status_id_idx" ON "tickets"("organization_id", "status", "id");

-- CreateIndex
CREATE INDEX "tickets_organization_id_assignee_id_id_idx" ON "tickets"("organization_id", "assignee_id", "id");

-- CreateIndex
CREATE INDEX "tickets_customer_id_id_idx" ON "tickets"("customer_id", "id");

-- CreateIndex
CREATE INDEX "tickets_assignee_id_idx" ON "tickets"("assignee_id");

-- AddForeignKey
ALTER TABLE "ticket_messages" ADD CONSTRAINT "ticket_messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
