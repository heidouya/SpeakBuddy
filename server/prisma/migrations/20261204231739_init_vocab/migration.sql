-- pgvector 是这张表的前提：embedding 列的类型来自它。
-- Prisma 不会自己生成这一句（Unsupported 列只声明类型），所以手工补在最前面。
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateTable
CREATE TABLE "vocab_entries" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "word" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "sentence" TEXT NOT NULL,
    "source" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "embedding" vector(1024),

    CONSTRAINT "vocab_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vocab_entry_session_created_idx" ON "vocab_entries"("session_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "vocab_entry_session_word_key" ON "vocab_entries"("session_id", "word", "language");
