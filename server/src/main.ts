import { ValidationPipe } from '@nestjs/common';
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

  // 部署在 nginx / 网关后面时才开：相信 X-Forwarded-For，否则限流会按反代地址算，
  // 所有人共用同一个桶。没在反代后面时绝不能开，否则调用方能自己报 IP 绕过限流。
  if (process.env.TRUST_PROXY === '1') {
    app.getHttpAdapter().getInstance().set('trust proxy', true);
  }

  // 统一校验请求体：去掉多余字段，类型自动转换，错误信息用 DTO 里的中文
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  console.log(`SpeakBuddy server is running: http://localhost:${port}/api`);
}

void bootstrap();