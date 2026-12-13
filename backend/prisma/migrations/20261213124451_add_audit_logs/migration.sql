-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('ORGANIZATION_CREATED', 'LOGIN_SUCCEEDED', 'LOGIN_FAILED', 'SESSION_REUSE_DETECTED', 'PASSWORD_CHANGED', 'USER_CREATED', 'USER_UPDATED', 'USER_ROLE_CHANGED', 'USER_DEACTIVATED', 'USER_REACTIVATED', 'TEAM_CREATED', 'TEAM_UPDATED', 'TEAM_DELETED', 'TEAM_MEMBER_ADDED', 'TEAM_MEMBER_REMOVED', 'ARTICLE_PUBLISHED', 'ARTICLE_UPDATED', 'ARTICLE_UNPUBLISHED', 'ARTICLE_DELETED');

-- CreateEnum
CREATE TYPE "AuditTargetType" AS ENUM ('ORGANIZATION', 'USER', 'TEAM', 'ARTICLE');

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "actor_id" UUID,
    "actor_name" TEXT,
    "actor_email" TEXT,
    "action" "AuditAction" NOT NULL,
    "target_type" "AuditTargetType",
    "target_id" UUID,
    "target_label" TEXT,
    "metadata" JSONB,
    "ip_address" TEXT,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_logs_organization_id_id_idx" ON "audit_logs"("organization_id", "id");

-- CreateIndex
CREATE INDEX "audit_logs_organization_id_action_id_idx" ON "audit_logs"("organization_id", "action", "id");

-- CreateIndex
CREATE INDEX "audit_logs_organization_id_actor_id_id_idx" ON "audit_logs"("organization_id", "actor_id", "id");

-- CreateIndex
CREATE INDEX "audit_logs_organization_id_target_id_id_idx" ON "audit_logs"("organization_id", "target_id", "id");

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Append-only: an audit entry can't be changed after it's written, not even
-- by a bug in the app. (Rows still go when their organization is deleted.)
CREATE FUNCTION audit_logs_reject_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$;

CREATE TRIGGER audit_logs_append_only
BEFORE UPDATE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION audit_logs_reject_update();
