import { BadRequestException, HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { MetricsService } from '../metrics/metrics.service.js';
import { readLlmCredentials } from './llm.credentials.js';
import { LlmService } from './llm.service.js';

function createService(env: Record<string, string> = {}): LlmService {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return new LlmService(config, new MetricsService());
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

/** 造一个 SSE 响应体，chunk 之间刻意切开，模拟真实的分包 */
function sseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });

  return { ok: true, status: 200, body } as unknown as Response;
}

function deltaLine(text: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
}

async function collect(stream: AsyncGenerator<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const chunk of stream) {
    out.push(chunk);
  }
  return out;
}

describe('LlmService.chatStream', () => {
  it('按增量吐出内容，并在 [DONE] 处停下', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([deltaLine('Hel'), deltaLine('lo'), 'data: [DONE]\n\n', deltaLine('不该出现')]),
      ),
    );

    const service = createService({ LLM_API_KEY: 'sk-server-123456' });
    const chunks = await collect(service.chatStream([{ role: 'user', content: 'hi' }]));

    expect(chunks).toEqual(['Hel', 'lo']);
  });

  it('一行被拆在两个 chunk 里也能拼回来', async () => {
    const line = deltaLine('完整的一句');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([line.slice(0, 12), line.slice(12), 'data: [DO', 'NE]\n\n']),
      ),
    );

    const service = createService({ LLM_API_KEY: 'sk-server-123456' });
    const chunks = await collect(service.chatStream([{ role: 'user', content: 'hi' }]));

    expect(chunks.join('')).toBe('完整的一句');
  });

  it('心跳、空 delta 与坏 JSON 都不影响后续解析', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([
          ': keep-alive\n\n',
          'data: {坏掉的 json}\n\n',
          `data: ${JSON.stringify({ choices: [{ delta: { role: 'assistant' } }] })}\n\n`,
          deltaLine('ok'),
          'data: [DONE]\n\n',
        ]),
      ),
    );

    const service = createService({ LLM_API_KEY: 'sk-server-123456' });
    const chunks = await collect(service.chatStream([{ role: 'user', content: 'hi' }]));

    expect(chunks).toEqual(['ok']);
  });

  it('请求体带 stream 标记，Accept 声明事件流', async () => {
    const fetchMock = vi.fn(async () => sseResponse(['data: [DONE]\n\n']));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService({ LLM_API_KEY: 'sk-server-123456' });
    await collect(service.chatStream([{ role: 'user', content: 'hi' }]));

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).stream).toBe(true);
    expect((init.headers as Record<string, string>).Accept).toBe('text/event-stream');
  });

  it('鉴权失败照样映射成 llm_key_invalid', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => errorResponse(401)));

    const service = createService();
    await expect(
      collect(
        service.chatStream([{ role: 'user', content: 'hi' }], undefined, {
          provider: 'deepseek',
          apiKey: 'sk-wrong-123456',
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => errorCode(error) === 'llm_key_invalid');
  });
});

/** 已经吐出一段再断掉的响应体：用来验证「开口之后不重来」 */
function brokenStream(): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(deltaLine('He')));
      // 必须异步再报错：同一个 start() 里 error() 会把刚入队的那块丢掉，
      // 那样就变成「一个字都没吐」，测不到要测的场景
      setTimeout(() => controller.error(new Error('socket hang up')), 0);
    },
  });

  return { ok: true, status: 200, body } as unknown as Response;
}

describe('LlmService 的重试与预算', () => {
  const baseEnv = { LLM_API_KEY: 'sk-server-123456', LLM_RETRY_BACKOFF_MS: '0' };

  it('429 之后重试一次就成功，用户只看到正常回复', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429))
      .mockResolvedValueOnce(okResponse('hi there'));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(baseEnv);
    await expect(service.chat([{ role: 'user', content: 'hi' }])).resolves.toBe('hi there');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('密钥无效不重试，别白花一次额度', async () => {
    const fetchMock = vi.fn(async () => errorResponse(401));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(baseEnv);
    await expect(
      service.chat([{ role: 'user', content: 'hi' }], undefined, {
        provider: 'deepseek',
        apiKey: 'sk-wrong-123456',
      }),
    ).rejects.toSatisfy((error: unknown) => errorCode(error) === 'llm_key_invalid');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('一直 429 就按上限停手，透出原来的错误', async () => {
    const fetchMock = vi.fn(async () => errorResponse(429));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(baseEnv);
    await expect(
      service.chat([{ role: 'user', content: 'hi' }]),
    ).rejects.toSatisfy((error: unknown) => errorCode(error) === 'llm_rate_limited');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('重试次数可以配到 3 次', async () => {
    const fetchMock = vi.fn(async () => errorResponse(503));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService({ ...baseEnv, LLM_MAX_ATTEMPTS: '3' });
    await expect(service.chat([{ role: 'user', content: 'hi' }])).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === 'llm_unavailable',
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('预算耗尽后不再重试', async () => {
    const fetchMock = vi.fn(async () => errorResponse(429));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService({ ...baseEnv, LLM_BUDGET_MS: '1' });
    await expect(service.chat([{ role: 'user', content: 'hi' }])).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === 'llm_rate_limited',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('流式：还没吐字就失败，可以重来一次', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(sseResponse([deltaLine('Hel'), deltaLine('lo'), 'data: [DONE]\n\n']));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(baseEnv);
    const chunks = await collect(service.chatStream([{ role: 'user', content: 'hi' }]));

    expect(chunks).toEqual(['Hel', 'lo']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('流式：已经吐过字就不重来，避免两个开头', async () => {
    const fetchMock = vi.fn(async () => brokenStream());
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(baseEnv);
    await expect(
      collect(service.chatStream([{ role: 'user', content: 'hi' }])),
    ).rejects.toBeInstanceOf(Error);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('LlmService 的工具调用', () => {
  async function collectEvents(
    stream: AsyncGenerator<import('./llm.types.js').LlmStreamEvent>,
  ): Promise<import('./llm.types.js').LlmStreamEvent[]> {
    const out: import('./llm.types.js').LlmStreamEvent[] = [];
    for await (const event of stream) {
      out.push(event);
    }
    return out;
  }

  function toolLine(partial: unknown): string {
    return `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [partial] } }] })}\n\n`;
  }

  it('把分片给的 tool_calls 拼成完整调用，参数碎成三块也能拼回来', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([
          toolLine({ index: 0, id: 'call_a', function: { name: 'lookup_word', arguments: '{"wo' } }),
          toolLine({ index: 0, function: { arguments: 'rd":' } }),
          toolLine({ index: 0, function: { arguments: '"look"}' } }),
          'data: [DONE]\n\n',
        ]),
      ),
    );

    const service = createService({ LLM_API_KEY: 'sk-server-123456' });
    const events = await collectEvents(
      service.streamTurn([{ role: 'user', content: 'what does look mean?' }], {
        tools: [
          {
            type: 'function',
            function: { name: 'lookup_word', description: '查词', parameters: { type: 'object' } },
          },
        ],
      }),
    );

    expect(events).toEqual([
      {
        type: 'tool-calls',
        calls: [{ id: 'call_a', name: 'lookup_word', arguments: '{"word":"look"}' }],
      },
    ]);
  });

  it('两个并行工具调用按 index 分开攒', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([
          toolLine({ index: 0, id: 'call_a', function: { name: 'lookup_word', arguments: '{}' } }),
          toolLine({ index: 1, id: 'call_b', function: { name: 'lookup_word', arguments: '{}' } }),
          'data: [DONE]\n\n',
        ]),
      ),
    );

    const service = createService({ LLM_API_KEY: 'sk-server-123456' });
    const events = await collectEvents(service.streamTurn([{ role: 'user', content: 'hi' }]));
    const toolEvent = events.find((event) => event.type === 'tool-calls');

    expect(toolEvent?.type === 'tool-calls' && toolEvent.calls.map((call) => call.id)).toEqual([
      'call_a',
      'call_b',
    ]);
  });

  it('请求体带上 tools，tool 消息按协议序列化', async () => {
    const fetchMock = vi.fn(async () => sseResponse([deltaLine('ok'), 'data: [DONE]\n\n']));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService({ LLM_API_KEY: 'sk-server-123456' });
    await collectEvents(
      service.streamTurn(
        [
          { role: 'user', content: 'what does look mean?' },
          {
            role: 'assistant',
            content: '',
            toolCalls: [{ id: 'call_a', name: 'lookup_word', arguments: '{"word":"look"}' }],
          },
          { role: 'tool', toolCallId: 'call_a', content: '{"word":"look","meanings":["看"]}' },
        ],
        {
          tools: [
            {
              type: 'function',
              function: { name: 'lookup_word', description: '查词', parameters: { type: 'object' } },
            },
          ],
        },
      ),
    );

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as {
      tools?: Array<{ function: { name: string } }>;
      tool_choice?: string;
      messages: Array<Record<string, unknown>>;
    };

    expect(body.tools?.[0].function.name).toBe('lookup_word');
    expect(body.tool_choice).toBe('auto');
    // 只调工具不说话时 content 得是 null，空串会被某些厂商当成空回复
    expect(body.messages[1]).toMatchObject({
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'call_a', type: 'function', function: { name: 'lookup_word' } }],
    });
    expect(body.messages[2]).toMatchObject({ role: 'tool', tool_call_id: 'call_a' });
  });

  it('chatStream 只吐文本，工具事件不会漏进来', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sseResponse([
          toolLine({ index: 0, id: 'call_a', function: { name: 'lookup_word', arguments: '{}' } }),
          'data: [DONE]\n\n',
        ]),
      ),
    );

    const service = createService({ LLM_API_KEY: 'sk-server-123456' });
    const chunks = await collect(service.chatStream([{ role: 'user', content: 'hi' }]));

    expect(chunks).toEqual([]);
  });

  it('不带工具时请求体里没有 tools 字段', async () => {
    const fetchMock = vi.fn(async () => sseResponse(['data: [DONE]\n\n']));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService({ LLM_API_KEY: 'sk-server-123456' });
    await collect(service.chatStream([{ role: 'user', content: 'hi' }]));

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).tools).toBeUndefined();
  });
});

describe('LlmService 的跨厂商回退', () => {
  /** 主厂商 deepseek + 回退 moonshot，用来观察「换了家」 */
  const chainEnv = {
    LLM_API_KEY: 'sk-server-123456',
    LLM_PROVIDER: 'deepseek',
    LLM_FALLBACK_PROVIDERS: 'moonshot',
    LLM_API_KEY_MOONSHOT: 'sk-moon-123456',
    LLM_RETRY_BACKOFF_MS: '0',
  };

  function hosts(fetchMock: { mock: { calls: unknown[][] } }): string[] {
    return fetchMock.mock.calls.map((call) => new URL(String(call[0])).host);
  }

  it('主厂商连续失败后换到回退厂商，用户拿到正常回复', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(okResponse('from kimi'));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(chainEnv);
    await expect(service.chat([{ role: 'user', content: 'hi' }])).resolves.toBe('from kimi');

    expect(hosts(fetchMock)).toEqual([
      'api.deepseek.com',
      'api.deepseek.com',
      'api.moonshot.cn',
    ]);
  });

  it('密钥被拒也换家：这是这一家的问题，不是请求的问题', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(401))
      .mockResolvedValueOnce(okResponse('from kimi'));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(chainEnv);
    await expect(service.chat([{ role: 'user', content: 'hi' }])).resolves.toBe('from kimi');

    // 401 不原地重试，直接换下一家
    expect(hosts(fetchMock)).toEqual(['api.deepseek.com', 'api.moonshot.cn']);
  });

  it('请求被拒（材料太长）不换家，换谁都得拒', async () => {
    const fetchMock = vi.fn(async () => errorResponse(400));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(chainEnv);
    await expect(
      service.chat([{ role: 'user', content: 'hi' }]),
    ).rejects.toSatisfy((error: unknown) => errorCode(error) === 'llm_bad_request');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('访客密钥只有他自己那一家，绝不偷偷换到站点厂商', async () => {
    const fetchMock = vi.fn(async () => errorResponse(401));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(chainEnv);
    await expect(
      service.chat([{ role: 'user', content: 'hi' }], undefined, {
        provider: 'zhipu',
        apiKey: 'sk-visitor-123456',
      }),
    ).rejects.toSatisfy((error: unknown) => errorCode(error) === 'llm_key_invalid');

    expect(hosts(fetchMock)).toEqual(['open.bigmodel.cn']);
  });

  it('流式：主厂商挂了也能无缝换到下一家', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(sseResponse([deltaLine('从 Kimi'), 'data: [DONE]\n\n']));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(chainEnv);
    const chunks = await collect(service.chatStream([{ role: 'user', content: 'hi' }]));

    expect(chunks.join('')).toBe('从 Kimi');
    expect(hosts(fetchMock).at(-1)).toBe('api.moonshot.cn');
  });

  it('回退厂商没配密钥就当没有，不会打空请求', async () => {
    const fetchMock = vi.fn(async () => errorResponse(503));
    vi.stubGlobal('fetch', fetchMock);

    const service = createService({ ...chainEnv, LLM_API_KEY_MOONSHOT: '' });
    await expect(service.chat([{ role: 'user', content: 'hi' }])).rejects.toSatisfy(
      (error: unknown) => errorCode(error) === 'llm_unavailable',
    );

    // 两次都在主厂商，没有跑去打没有密钥的那家
    expect(hosts(fetchMock)).toEqual(['api.deepseek.com', 'api.deepseek.com']);
  });

  it('主厂商没配密钥、只配了回退时，服务端仍算「有密钥」', () => {
    const service = createService({
      LLM_PROVIDER: 'deepseek',
      LLM_FALLBACK_PROVIDERS: 'moonshot',
      LLM_API_KEY_MOONSHOT: 'sk-moon-123456',
    });

    expect(service.serverKeyConfigured).toBe(true);
  });
});

describe('LlmService 的调用流水', () => {
  const env = {
    LLM_API_KEY: 'sk-server-123456',
    LLM_PROVIDER: 'deepseek',
    LLM_FALLBACK_PROVIDERS: 'moonshot',
    LLM_API_KEY_MOONSHOT: 'sk-moon-123456',
    LLM_RETRY_BACKOFF_MS: '0',
  };

  it('把尝试次数、经过的厂商、回退标记都记进指标', async () => {
    const metrics = new MetricsService();
    const config = { get: (key: string) => env[key] } as unknown as ConfigService;
    const service = new LlmService(config, metrics);

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(errorResponse(503))
        .mockResolvedValueOnce(errorResponse(503))
        .mockResolvedValueOnce(okResponse('hi there')),
    );

    await service.chat([{ role: 'user', content: 'hi' }]);

    const snapshot = metrics.snapshot();
    const [record] = snapshot.recent;

    expect(snapshot.total).toBe(1);
    expect(snapshot.byOutcome.ok).toBe(1);
    expect(snapshot.fallback).toEqual({ count: 1, rate: 1 });
    expect(record.providers).toEqual(['deepseek', 'deepseek', 'moonshot']);
    expect(record.attempts).toBe(3);
    expect(record.fallback).toBe(true);
    expect(record.chars).toBe('hi there'.length);
  });

  it('流式记首字耗时，失败的记错误码', async () => {
    const metrics = new MetricsService();
    const config = { get: (key: string) => env[key] } as unknown as ConfigService;
    const service = new LlmService(config, metrics);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => sseResponse([deltaLine('Hi'), 'data: [DONE]\n\n'])),
    );
    await collect(service.chatStream([{ role: 'user', content: 'hi' }]));

    const ok = metrics.snapshot().recent.at(-1);
    expect(ok?.kind).toBe('stream');
    expect(ok?.outcome).toBe('ok');
    expect(ok?.firstTokenMs).toBeTypeOf('number');

    vi.stubGlobal('fetch', vi.fn(async () => errorResponse(401)));
    await expect(
      service.chat([{ role: 'user', content: 'hi' }], undefined, {
        provider: 'zhipu',
        apiKey: 'sk-wrong-123456',
      }),
    ).rejects.toBeInstanceOf(Error);

    expect(metrics.snapshot().byCode).toEqual({ llm_key_invalid: 1 });
  });
});