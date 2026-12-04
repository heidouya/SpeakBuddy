import { defineConfig } from 'vitest/config';

/**
 * 评测专用配置：只收 eval/ 下的 *.eval.ts，和日常单测（*.spec.ts）分开。
 * 单独一份是为了让 `npm test` 永远不联网，跑分必须显式 `npm run eval`。
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['eval/**/*.eval.ts'],
    // 一次跑批要发几十个请求，5 秒的默认超时必须放宽
    testTimeout: 30 * 60 * 1000,
    hookTimeout: 60 * 1000,
  },
});