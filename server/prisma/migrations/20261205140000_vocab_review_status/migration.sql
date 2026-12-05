ALTER TABLE "vocab_entries" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'new';
ALTER TABLE "vocab_entries" ADD COLUMN "review_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "vocab_entries" ADD COLUMN "last_review_at" TIMESTAMP(3);
