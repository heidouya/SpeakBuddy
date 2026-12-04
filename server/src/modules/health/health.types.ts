export interface HealthStatus {
  /** 服务状态，固定为 ok，非 ok 时前端直接提示后端不可用 */
  status: 'ok';
  /** 服务标识，便于前后端联调时确认连的是哪个服务 */
  service: string;
  /** 服务版本号 */
  version: string;
  /** 服务端当前时间（ISO 8601） */
  timestamp: string;
}