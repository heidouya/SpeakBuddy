#!/usr/bin/env node
/**
 * 状态文档过期检查。
 *
 * docs/status.md 开头记录了「对应提交 xxxx」。这个脚本对比它与当前 HEAD，
 * 落后太多就提示需要更新，避免状态文档悄悄变成过期信息。
 * 只做提醒，不参与构建，也不阻塞提交。
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 落后多少个提交算过期 */
const STALE_THRESHOLD = 10;

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const statusPath = resolve(repoRoot, 'docs/status.md');

function git(args) {
  return execSync(`git ${args}`, { cwd: repoRoot, encoding: 'utf8' }).trim();
}

let content;
try {
  content = readFileSync(statusPath, 'utf8');
} catch {
  console.error(`找不到 ${statusPath}，状态文档缺失`);
  process.exit(1);
}

const matched = content.match(/对应提交\s*`?([0-9a-f]{7,40})`?/i);
if (!matched) {
  console.error('状态文档里没有找到「对应提交 xxxxx」标记，请补上，否则无法判断新鲜度');
  process.exit(1);
}

const recorded = matched[1];
const head = git('rev-parse --short HEAD');

let recordedType = '';
try {
  // 不用 ^{commit} 这种写法：Windows 的 cmd 会把 ^ 当转义符吃掉
  recordedType = git(`cat-file -t ${recorded}`);
} catch {
  recordedType = '';
}

if (recordedType !== 'commit') {
  console.error(`状态文档记录的提交 ${recorded} 不存在于当前仓库，可能来自别处或已重写历史。`);
  console.error(`当前最新提交是 ${head}，请核对后更新 docs/status.md。`);
  process.exit(1);
}

let behind = 0;
try {
  behind = Number(git(`rev-list --count ${recorded}..HEAD`)) || 0;
} catch {
  console.error(`状态文档记录的提交 ${recorded} 不在当前分支历史上，请核对。`);
  process.exit(1);
}

if (behind > STALE_THRESHOLD) {
  console.error(`状态文档已落后 ${behind} 个提交（记录 ${recorded}，当前 ${head}）。`);
  console.error('请更新 docs/status.md 的进度与「对应提交」，再继续。');
  process.exit(1);
}

console.log(`状态文档看起来是新的：记录 ${recorded}，当前 ${head}，落后 ${behind} 个提交。`);