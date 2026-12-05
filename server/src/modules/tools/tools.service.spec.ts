import type { LlmToolCall } from '../llm/llm.types.js';
import { MetricsService } from '../metrics/metrics.service.js';
import type { EmbeddingService } from '../vocab/embedding.service.js';
import { MemoryVocabStore } from '../vocab/memory-vocab.store.js';
import { ListVocabTool } from './list-vocab.tool.js';
import { LookupWordTool } from './lookup-word.tool.js';
import { MarkReviewedTool } from './mark-reviewed.tool.js';
import { SaveVocabTool } from './save-vocab.tool.js';
import { ToolsService } from './tools.service.js';
import type { AgentTool, ToolContext } from './tools.types.js';

const context: ToolContext = { language: 'en', sessionId: 's-1' };

/** 没配向量服务时的替身 */
const noEmbedder = { available: false, embed: async () => null } as unknown as EmbeddingService;

function create(extraTools: AgentTool[] = []): {
  service: ToolsService;
  metrics: MetricsService;
  store: MemoryVocabStore;
} {
  const metrics = new MetricsService();
  const store = new MemoryVocabStore();
  const service = new ToolsService(
    new LookupWordTool(),
    new SaveVocabTool(store, noEmbedder),
    new ListVocabTool(store, noEmbedder),
    new MarkReviewedTool(store),
    metrics,
  );

  // 测试里需要注入一个会抛错的工具，走反射把它塞进注册表（生产代码里没有这类工具）
  for (const tool of extraTools) {
    (service as unknown as { registry: Map<string, AgentTool> }).registry.set(
      tool.definition.function.name,
      tool,
    );
    (
      service as unknown as { definitions: unknown[] }
    ).definitions = [
      ...(service as unknown as { definitions: unknown[] }).definitions,
      tool.definition,
    ];
  }

  return { service, metrics, store };
}

function call(name: string, args: unknown, id = 'call_1'): LlmToolCall {
  return {
    id,
    name,
    arguments: typeof args === 'string' ? args : JSON.stringify(args),
  };
}

describe('ToolsService', () => {
  it('交给模型的定义是 OpenAI 兼容格式', () => {
    const { service } = create();
    const [definition] = service.getDefinitions();

    expect(definition.type).toBe('function');
    expect(definition.function.name).toBe('lookup_word');
    expect(definition.function.parameters).toMatchObject({ required: ['word'] });
  });

  it('查到词时回填紧凑 JSON，并记一条 ok 流水', async () => {
    const { service, metrics } = create();

    const result = await service.execute(call('lookup_word', { word: 'look' }), context);

    expect(result.outcome).toBe('ok');
    expect(result.observation).toContain('看');
    expect(metrics.snapshot().tools).toMatchObject({
      total: 1,
      byOutcome: { ok: 1, miss: 0, error: 0 },
      byTool: { lookup_word: 1 },
    });
  });

  it('词表里没有时算 miss，不算错', async () => {
    const { service, metrics } = create();

    const result = await service.execute(call('lookup_word', { word: 'zzzz' }), context);

    expect(result.outcome).toBe('miss');
    expect(result.observation).toContain('found');
    expect(metrics.snapshot().tools.byOutcome.miss).toBe(1);
  });

  it('没给词时不抛错，回填一句可以照着做的说明', async () => {
    const { service } = create();

    const result = await service.execute(call('lookup_word', {}), context);

    expect(result.outcome).toBe('miss');
    expect(result.observation).toContain('note');
  });

  it('不存在的工具名：回填而不是抛异常', async () => {
    const { service, metrics } = create();

    const result = await service.execute(call('delete_everything', {}), context);

    expect(result.outcome).toBe('error');
    expect(result.code).toBe('unknown_tool');
    expect(result.observation).toContain('没有叫');
    expect(metrics.snapshot().tools.byOutcome.error).toBe(1);
  });

  it('参数不是合法 JSON：记 bad_arguments，仍然回填', async () => {
    const { service } = create();

    const result = await service.execute(
      call('lookup_word', '{"word": 半截'),
      context,
    );

    expect(result.outcome).toBe('error');
    expect(result.code).toBe('bad_arguments');
    expect(result.observation).toContain('JSON');
  });

  it('工具自己抛错也被兜住，code 是 tool_error', async () => {
    const boom: AgentTool = {
      definition: {
        type: 'function',
        function: {
          name: 'boom',
          description: '总是失败',
          parameters: { type: 'object', properties: {} },
        },
      },
      execute: async () => {
        throw new Error('内部炸了');
      },
    };
    const { service, metrics } = create([boom]);

    const result = await service.execute(call('boom', {}), context);

    expect(result.outcome).toBe('error');
    expect(result.code).toBe('tool_error');
    expect(result.observation).toContain('内部炸了');
    expect(metrics.snapshot().tools.recent.at(-1)).toMatchObject({
      tool: 'boom',
      outcome: 'error',
      code: 'tool_error',
    });
  });
});