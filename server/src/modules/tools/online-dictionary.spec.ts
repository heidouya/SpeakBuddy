import { afterEach, describe, expect, it, vi } from 'vitest';
import { OnlineDictionaryTool } from './online-dictionary.tool.js';
import type { ToolContext } from './tools.types.js';

const context: ToolContext = { language: 'en', sessionId: 's-1' };

function mockResponse(status: number, body: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  } as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OnlineDictionaryTool', () => {
  it('缺 word 参数直接 miss，不发请求', async () => {
    const fetchStub = vi.fn();
    vi.stubGlobal('fetch', fetchStub);

    const tool = new OnlineDictionaryTool();
    const result = await tool.execute({}, context);

    expect(result.outcome).toBe('miss');
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('命中条目：回填音标与前三条释义，结局 ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockResponse(200, [
          {
            word: 'serendipity',
            phonetic: '/ˌserənˈdɪpəti/',
            meanings: [
              { partOfSpeech: 'noun', definitions: [{ definition: 'The occurrence of happy events by chance.' }] },
              { partOfSpeech: 'noun', definitions: [{ definition: 'A lucky find.' }] },
            ],
          },
        ]),
      ),
    );

    const tool = new OnlineDictionaryTool();
    const result = await tool.execute({ word: 'serendipity' }, context);

    expect(result.outcome).toBe('ok');
    const payload = JSON.parse(result.content) as {
      word: string;
      phonetic: string;
      meanings: Array<{ pos: string; definition: string }>;
    };
    expect(payload.word).toBe('serendipity');
    expect(payload.phonetic).toBe('/ˌserənˈdɪpəti/');
    expect(payload.meanings).toHaveLength(2);
    expect(payload.meanings[0].pos).toBe('noun');
  });

  it('词典 404 按 miss 回填，不抛错', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => mockResponse(404, { title: 'No definitions' })));

    const tool = new OnlineDictionaryTool();
    const result = await tool.execute({ word: 'zzzqqx' }, context);

    expect(result.outcome).toBe('miss');
    expect(result.content).toContain('"found":false');
  });

  it('上游 5xx 抛错，交给上层兜成 error observation', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => mockResponse(500, {})));

    const tool = new OnlineDictionaryTool();
    await expect(tool.execute({ word: 'hello' }, context)).rejects.toThrow(/500/);
  });

  it('条目没有可用释义时按 miss 回填', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => mockResponse(200, [{ word: 'hello', meanings: [] }])));

    const tool = new OnlineDictionaryTool();
    const result = await tool.execute({ word: 'hello' }, context);

    expect(result.outcome).toBe('miss');
  });
});
