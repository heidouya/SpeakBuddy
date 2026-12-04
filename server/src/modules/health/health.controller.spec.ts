import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('返回 ok 状态与服务标识', () => {
    const controller = new HealthController();
    const result = controller.getHealth();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('speakbuddy-server');
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });
});