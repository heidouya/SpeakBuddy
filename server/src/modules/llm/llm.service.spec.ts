import { BadRequestException, HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { readLlmCredentials } from './llm.credentials.js';
import { LlmService } from './llm.service.js';

function createService(env: Record<string, string> = {}): LlmService {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new LlmService(config);
}

function errorCode(error: unknown): string | undefined {
  if (error instanceof HttpException) {
    const response = error.getResponse();
    if (typeof response === 'object' && response !== null) {
      return (response as { code?: string }).code;
    }
  }
  return undefined;
}

/** 造一个成功的 OpenAI 兼容响应 */
function okResponse(content = 'hello'): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }] }),
  } as unknown as Response;
}

function errorResponse(status: number): Response {
  return {
    ok: false,
    status,
    text: async () => '{"error":"test"}',
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('readLlmCredentials', () => {
  it('没有密钥时返回 undefined，表示用服务端的配置', () => {
    expect(readLlmCredentials(undefined, 'deepseek')).toBeUndefined();
    expect(readLlmCredentials('   ', undefined)).toBeUndefined();
  });

  it('没写厂商时按默认厂商处理', () => {
    expect(readLlmCredentials(' sk-test-123456 ', undefined)).toEqual({
      provider: 'deepseek',
      apiKey: 'sk-test-123456',
    });
  });

  it('厂商不在白名单时抛 400', () => {
    try {
      readLlmCredentials('sk-test-123456', 'some-proxy');
      throw new Error('应该抛异常');
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect(errorCode(error)).toBe('llm_provider_invalid');
    }
  });
});

describe('LlmService', () => {
  it('访客没填、服务端也没配时，返回 llm_key_missing', async () => {
    const service = createService();
    await expect(service.chat([{ role: 'user', content: 'hi' }])).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === 'llm_key_missing',
    );
    expect(service.serverKeyConfigured).toBe(false);
  });

  it('访客密钥优先，走白名单里的地址与模型', async () => {
    const fetchMock = vi.fn(async () => okResponse('hi there'));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService();
    const reply = await service.chat([{ role: 'user', content: 'hi' }], undefined, {
      provider: 'moonshot',
      apiKey: 'sk-visitor-123456',
    });

    expect(reply).toBe('hi there');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.moonshot.cn/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-visitor-123456');
    expect(JSON.parse(String(init.body)).model).toBe('moonshot-v1-8k');
  });

  it('访客没填时回落到服务端密钥', async () => {
    const fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal('fetch', fetchMock);

    const service = createService({ LLM_API_KEY: 'sk-server-123456', LLM_PROVIDER: 'deepseek' });
    await service.chat([{ role: 'user', content: 'hi' }]);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-server-123456');
  });

  it('厂商返回 401 时给出可区分的 llm_key_invalid', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => errorResponse(401)));

    const service = createService();
    await expect(
      service.chat([{ role: 'user', content: 'hi' }], undefined, {
        provider: 'deepseek',
        apiKey: 'sk-wrong-123456',
      }),
    ).rejects.toSatisfy((error: unknown) => errorCode(error) === 'llm_key_invalid');
  });

  it('余额不足（402）单独给提示', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => errorResponse(402)));

    const service = createService();
    await expect(
      service.verify({ provider: 'zhipu', apiKey: 'sk-empty-123456' }),
    ).rejects.toSatisfy((error: unknown) => errorCode(error) === 'llm_insufficient_balance');
  });

  it('verify 成功时返回厂商、模型与耗时', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => okResponse('OK')));

    const service = createService();
    const result = await service.verify({ provider: 'zhipu', apiKey: 'sk-ok-123456' });

    expect(result.provider).toBe('zhipu');
    expect(result.providerLabel).toBe('智谱 GLM');
    expect(result.model).toBe('glm-4-flash');
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('密钥太短不发请求，直接 400', async () => {
    const fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal('fetch', fetchMock);

    const service = createService();
    await expect(
      service.chat([{ role: 'user', content: 'hi' }], undefined, {
        provider: 'deepseek',
        apiKey: 'sk-1',
      }),
    ).rejects.toSatisfy((error: unknown) => errorCode(error) === 'llm_key_malformed');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});