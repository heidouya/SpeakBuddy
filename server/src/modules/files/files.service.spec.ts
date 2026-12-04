import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';
import { MemorySessionStore } from '../session/memory-session.store.js';
import { SessionService } from '../session/session.service.js';
import { FilesService } from './files.service.js';
import { MAX_MATERIAL_CHARS } from './files.types.js';

function buildFile(name: string, content: Buffer | string): Express.Multer.File {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  return {
    originalname: name,
    buffer,
    size: buffer.length,
    mimetype: 'text/plain',
    fieldname: 'file',
    encoding: '7bit',
    destination: '',
    filename: name,
    path: '',
    stream: undefined as never,
  } as Express.Multer.File;
}

describe('FilesService', () => {
  let sessions: SessionService;
  let service: FilesService;

  beforeEach(() => {
    sessions = new SessionService(new MemorySessionStore());
    service = new FilesService(sessions);
  });

  it('解析 txt 并把材料挂到新会话上', async () => {
    const result = await service.upload(buildFile('lesson.txt', 'Hello there.\n\n\n\nGood bye.'));

    expect(result.fileName).toBe('lesson.txt');
    expect(result.charCount).toBeGreaterThan(0);
    expect(result.text).toContain('Hello there.');
    // 连续空行被压缩成一个空行
    expect(result.text).not.toContain('\n\n\n');

    const session = await sessions.find(result.sessionId);
    expect(session?.material.text).toBe(result.text);
    expect(session?.material.name).toBe('lesson.txt');
    expect(session?.material.kind).toBe('.txt');
  });

  it('传入已有 sessionId 时复用会话', async () => {
    const existing = await sessions.create();
    const result = await service.upload(buildFile('a.txt', 'text'), existing.id);
    expect(result.sessionId).toBe(existing.id);
    const session = await sessions.find(existing.id);
    expect(session?.material.text).toBe('text');
  });

  it('不支持的扩展名直接拒绝', async () => {
    await expect(service.upload(buildFile('notes.md', '# title'))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('空内容视为解析失败', async () => {
    await expect(service.upload(buildFile('empty.txt', '   \n\n  '))).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('没有文件时报 400', async () => {
    await expect(service.upload(undefined)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('超长文本截断并标记 truncated', async () => {
    const long = 'a'.repeat(MAX_MATERIAL_CHARS + 500);
    const result = await service.upload(buildFile('long.txt', long));

    expect(result.truncated).toBe(true);
    expect(result.charCount).toBe(MAX_MATERIAL_CHARS);
    expect(result.text.length).toBe(MAX_MATERIAL_CHARS);
  });

  it('清空材料后会话历史仍在', async () => {
    const uploaded = await service.upload(buildFile('a.txt', 'material'));
    await sessions.appendTurn(uploaded.sessionId, 'user', 'Hi');

    const cleared = await service.clear(uploaded.sessionId);

    const session = await sessions.find(cleared.sessionId);
    expect(session?.material.text).toBeNull();
    expect(session?.turns.length).toBe(1);
  });

  it('getMaterial 读回材料，清空后返回 null', async () => {
    const uploaded = await service.upload(buildFile('a.txt', 'material'));
    const view = await service.getMaterial(uploaded.sessionId);

    expect(view.material?.fileName).toBe('a.txt');
    expect(view.material?.text).toBe('material');

    await service.clear(uploaded.sessionId);
    const cleared = await service.getMaterial(uploaded.sessionId);
    expect(cleared.material).toBeNull();
  });
});
