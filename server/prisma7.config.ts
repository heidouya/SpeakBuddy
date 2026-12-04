// Prisma 7 的配置入口：schema 路径、迁移目录、连接串来源。
// 只有 CLI（generate / migrate / studio）读这个文件；运行时的连接由 PrismaService 自己拿 DATABASE_URL。
import 'dotenv/config'
import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['DATABASE_URL'],
  },
})