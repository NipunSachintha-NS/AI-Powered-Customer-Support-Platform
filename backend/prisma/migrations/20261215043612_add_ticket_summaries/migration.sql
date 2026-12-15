-- CreateTable
CREATE TABLE "ticket_summaries" (
    "ticket_id" UUID NOT NULL,
    "situation" TEXT NOT NULL,
    "progress" TEXT[],
    "next_step" TEXT NOT NULL,
    "last_message_id" UUID NOT NULL,
    "model" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_summaries_pkey" PRIMARY KEY ("ticket_id")
);

-- AddForeignKey
ALTER TABLE "ticket_summaries" ADD CONSTRAINT "ticket_summaries_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
