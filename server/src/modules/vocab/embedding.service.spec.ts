import type { ConfigService } from '@nestjs/config';
import { EmbeddingService } from './embedding.service.js';

/**
 * 向量服务的三条边界：没配置就当没有、调用失败不抛、维度不对就丢掉。
 * 这三条决定了「语义复习」是可选的增强，而不是新的单点故障。
 */
function service(env: Record<string, string>): EmbeddingService {
  return new EmbeddingService({
    get: (key: string) => env[key],
  } as unknown as ConfigService);
}

const FULL = {
  EMBEDDING_BASE_URL: 'https://example.com/v1/',
  EMBEDDING_API_KEY: 'sk-test',
  EMBEDDING_MODEL: 'bge-m3',
  EMBEDDING_DIMENSIONS: '3',
};

describe('EmbeddingService', () => {
  const realFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('缺任意一项就视为不可用，embed 返回 null 而不是报错', async () => {
    for (const missing of ['EMBEDDING_BASE_URL', 'EMBEDDING_API_KEY', 'EMBEDDING_MODEL']) {
      const env = { ...FULL } as Record<string, string>;
      delete env[missing];
      const embedder = service(env);
      expect(embedder.available).toBe(false);
      await expect(embedder.embed('coffee')).resolves.toBeNull();
    }
  });

  it('正常返回时去掉末尾斜杠拼 /embeddings，并取出向量', async () => {
    let calledUrl = '';
    let calledBody = '';
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calledUrl = String(url);
      calledBody = String(init.body);
      return new Response(JSON.stringify({ data: [{ embedding: [0.1, 0.2, 0.3] }] }), {
        status: 200,
      });
    }) as typeof fetch;

    const embedder = service(FULL);
    await expect(embedder.embed('  coffee  ')).resolves.toEqual([0.1, 0.2, 0.3]);
    expect(calledUrl).toBe('https://example.com/v1/embeddings');
    expect(JSON.parse(calledBody)).toMatchObject({ model: 'bge-m3', input: 'coffee' });
  });

  it('维度与 schema 不一致时丢弃：写进 vector(1024) 列会直接失败', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ data: [{ embedding: [0.1, 0.2] }] }), {
        status: 200,
      })) as typeof fetch;

    await expect(service(FULL).embed('coffee')).resolves.toBeNull();
  });

  it('接口报错、网络异常、返回体不对，都只是 null', async () => {
    globalThis.fetch = (async () => new Response('boom', { status: 500 })) as typeof fetch;
    await expect(service(FULL).embed('coffee')).resolves.toBeNull();

    globalThis.fetch = (async () => {
      throw new Error('timeout');
    }) as typeof fetch;
    await expect(service(FULL).embed('coffee')).resolves.toBeNull();

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ data: [] }), { status: 200 })) as typeof fetch;
    await expect(service(FULL).embed('coffee')).resolves.toBeNull();
  });

  it('默认不发 dimensions：天然定维的模型（bge-m3）收到这参数可能直接 400', async () => {
    let calledBody = '';
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      calledBody = String(init.body);
      return new Response(JSON.stringify({ data: [{ embedding: [0.1, 0.2, 0.3] }] }), {
        status: 200,
      });
    }) as typeof fetch;

    await service(FULL).embed('coffee');
    expect(JSON.parse(calledBody)).not.toHaveProperty('dimensions');
  });

  it('打开 EMBEDDING_SEND_DIMENSIONS 才在请求里指定维度（智谱 embedding-3 / OpenAI 这类可截断的模型）', async () => {
    let calledBody = '';
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      calledBody = String(init.body);
      return new Response(JSON.stringify({ data: [{ embedding: [0.1, 0.2, 0.3] }] }), {
        status: 200,
      });
    }) as typeof fetch;

    await service({ ...FULL, EMBEDDING_SEND_DIMENSIONS: 'true' }).embed('coffee');
    expect(JSON.parse(calledBody)).toMatchObject({ dimensions: 3 });
  });

  it('空文本不发起请求', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    await expect(service(FULL).embed('   ')).resolves.toBeNull();
    expect(calls).toBe(0);
  });
});