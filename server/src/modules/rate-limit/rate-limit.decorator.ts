import { SetMetadata } from '@nestjs/common';

export const RATE_LIMIT_KEY = 'rate-limit';

/**
 * 给路由挂限流。
 *
 * 只有显式标了的路由才限——健康检查、指标、模型配置这些「看一眼」的接口不限，
 * 免得面板自动刷新和探活把用户自己的额度吃掉。默认不限流是刻意的：
 * 新加接口时忘了标，结果是「漏了保护」，而不是「新接口一上线就 429」。
 */
export const RateLimit = (): MethodDecorator & ClassDecorator => SetMetadata(RATE_LIMIT_KEY, true);