-- 角色扮演情景卡随会话落库：JSON 存一张情景卡（标题/背景/角色/目标），自由对话时为 null。
-- 手写迁移：init_vocab 被手工改过，migrate dev 会要求 reset，远端库只走 deploy。
ALTER TABLE "sessions" ADD COLUMN "scenario" JSONB;
