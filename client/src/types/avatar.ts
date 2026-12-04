/**
 * 虚拟形象状态。
 * 这里是产品语义，不绑定任何具体实现：后续换成数字人 SDK 时，
 * 只需要在 Avatar 组件内部把状态映射成 SDK 的动作/口型参数，外部调用方不用改。
 */
export type AvatarStatus = 'idle' | 'listening' | 'thinking' | 'speaking' | 'offline'

/** 状态对应的中文提示，展示在形象下方 */
export const AVATAR_STATUS_TEXT: Record<AvatarStatus, string> = {
  idle: '准备就绪，点击按钮开始对话',
  listening: '正在听你说…',
  thinking: '让我想想…',
  speaking: '正在回答…',
  offline: '后端暂时没响应',
}