/**
 * 注入令牌单独放一个文件。
 * 放在 llm.module.ts 里会让 controller 与 module 互相 import，
 * ESM 下会变成「Cannot access before initialization」的运行时错误。
 */
export const LLM_PROVIDER = 'LLM_PROVIDER';