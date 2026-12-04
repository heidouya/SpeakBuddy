/**
 * 会话存储的注入令牌。
 *
 * 单独一个文件是为了避开 ESM 循环引用：模块文件与具体实现互相 import 时，
 * 单测跑得通、真起服务才报 `Cannot access before initialization`（见 AGENTS「已知坑」）。
 */
export const SESSION_STORE = 'SESSION_STORE';
