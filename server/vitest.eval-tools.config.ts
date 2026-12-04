import { defineConfig } from 'vitest/config';

/**
 * 工具选择跑批专用：只收 `*.tools-eval.ts`。
 *
 * 和提示词跑批分开一份配置，是因为两者花的钱和时间差得远
 * （这边每条用例至少两轮调用），`npm run eval` 不该顺手把它们一起跑了。
 */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['eval/**/*.tools-eval.ts'],
    testTimeout: 30 * 60 * 1000,
    hookTimeout: 60 * 1000,
  },
});