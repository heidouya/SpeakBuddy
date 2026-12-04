-- 会话滚动摘要：超出最近窗口的早期对话合并成一段事实要点，派生缓存。
-- 手写迁移：init_vocab 被手工改过，migrate dev 会要求 reset，远端库只走 deploy。
ALTER TABLE "sessions" ADD COLUMN "summary" TEXT;
