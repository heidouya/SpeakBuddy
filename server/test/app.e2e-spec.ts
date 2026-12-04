import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';

describe('HealthController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    // 与 main.ts 保持一致，测试里也要挂上 /api 前缀
    app.setGlobalPrefix('api');
    await app.init();
  });

  it('GET /api/health 返回服务状态', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/health')
      .expect(200);

    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'speakbuddy-server',
    });
    expect(typeof response.body.timestamp).toBe('string');
  });

  afterEach(async () => {
    await app.close();
  });
});