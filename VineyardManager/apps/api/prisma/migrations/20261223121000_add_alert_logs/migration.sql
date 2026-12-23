-- Weather / frost alert delivery log (v1.4.0 Slice E).
-- Additive table. Partial unique index is hand-written; Prisma 6 cannot express WHERE clauses.
-- Preserves digest_logs_scheduled_once, tasks_season_template_key_live_unique, and seasons partial indexes.

-- CreateEnum
CREATE TYPE "AlertLogKind" AS ENUM ('scheduled', 'test');

-- CreateEnum
CREATE TYPE "AlertLogStatus" AS ENUM ('sent', 'failed', 'skipped');

-- CreateTable
CREATE TABLE "alert_logs" (
    "id" UUID NOT NULL,
    "vineyard_id" UUID NOT NULL,
    "user_id" UUID,
    "recipient_email" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "event_key" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "kind" "AlertLogKind" NOT NULL,
    "status" "AlertLogStatus" NOT NULL,
    "error" TEXT,
    "provider_message_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),

    CONSTRAINT "alert_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "alert_logs_vineyard_id_category_created_at_idx" ON "alert_logs"("vineyard_id", "category", "created_at");

-- CreateIndex
CREATE INDEX "alert_logs_user_id_category_sent_at_idx" ON "alert_logs"("user_id", "category", "sent_at");

-- AddForeignKey
ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_vineyard_id_fkey" FOREIGN KEY ("vineyard_id") REFERENCES "vineyards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_logs" ADD CONSTRAINT "alert_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Partial unique index (hand-written; Prisma 6 cannot express WHERE clauses).
-- At most one SCHEDULED alert row per (vineyard, user, category, event). Test sends are unlimited.
-- Scheduled rows always carry user_id (NULLs would not collide).
CREATE UNIQUE INDEX "alert_logs_scheduled_once" ON "alert_logs"("vineyard_id", "user_id", "category", "event_key") WHERE "kind" = 'scheduled';
