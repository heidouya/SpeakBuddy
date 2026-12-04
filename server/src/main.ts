import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  // 所有接口统一挂在 /api 下，前端 vite 代理也只转发这一前缀
  app.setGlobalPrefix('api');

  // 前后端分离开发，只放行前端开发服务器来源，生产环境用 CORS_ORIGIN 覆盖
  app.enableCors({
    origin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  });

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`SpeakBuddy server is running: http://localhost:${port}/api`);
}

void bootstrap();