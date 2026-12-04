-- 语义检索的索引。Prisma 不认识 pgvector 的索引语法（schema 里只有 Unsupported 列），
-- 所以这条是手写迁移。HNSW + 余弦距离，和 prisma-vocab.store.ts 里的 `<=>` 对齐。
CREATE INDEX IF NOT EXISTS vocab_entry_embedding_idx
  ON "vocab_entries" USING hnsw ("embedding" vector_cosine_ops);