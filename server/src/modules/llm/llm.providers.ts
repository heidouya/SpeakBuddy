/**
 * 允许「访客自带密钥」的模型厂商白名单。
 *
 * 只在这里列出的厂商会被后端代理：地址和模型名都由服务端写死，
 * 前端只能选 id + 传密钥，不能传任意 base URL，避免后端变成任意地址的转发器。
 */
export const LLM_PROVIDER_IDS = ['deepseek', 'moonshot', 'dashscope', 'zhipu', 'openai'] as const;

export type LlmProviderId = (typeof LLM_PROVIDER_IDS)[number];

export interface LlmProviderPreset {
  id: LlmProviderId;
  /** 厂商名，设置面板里直接展示 */
  label: string;
  /** 一句话说明，帮用户挑一个 */
  note: string;
  /** 申请密钥的地址，面板里的「去申请」跳这里 */
  keyUrl: string;
  /** 密钥常见前缀，只用于输入框提示，不做校验 */
  keyPrefix: string;
  baseUrl: string;
  model: string;
}

export const LLM_PROVIDERS: Record<LlmProviderId, LlmProviderPreset> = {
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    note: '便宜、中文稳，日常陪练够用',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    keyPrefix: 'sk-',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  moonshot: {
    id: 'moonshot',
    label: 'Kimi',
    note: '上下文长，适合贴长材料',
    keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    keyPrefix: 'sk-',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
  },
  dashscope: {
    id: 'dashscope',
    label: '通义千问',
    note: '国内直连，注册即用',
    keyUrl: 'https://bailian.console.aliyun.com/?apiKey=1#/api-key',
    keyPrefix: 'sk-',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  zhipu: {
    id: 'zhipu',
    label: '智谱 GLM',
    note: '有免费模型，可以零成本先试',
    keyUrl: 'https://bigmodel.cn/usercenter/apikeys',
    keyPrefix: '',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    note: '需要海外网络，效果最稳',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPrefix: 'sk-',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
};

/** 服务端没有配置 LLM_PROVIDER 时的默认厂商 */
export const DEFAULT_PROVIDER_ID: LlmProviderId = 'deepseek';

export function isLlmProviderId(value: string): value is LlmProviderId {
  return (LLM_PROVIDER_IDS as readonly string[]).includes(value);
}