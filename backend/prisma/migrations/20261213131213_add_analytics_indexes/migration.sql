-- CreateIndex
CREATE INDEX "tickets_organization_id_created_at_idx" ON "tickets"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "tickets_organization_id_resolved_at_idx" ON "tickets"("organization_id", "resolved_at");
