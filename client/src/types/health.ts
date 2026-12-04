/** 与后端 modules/health/health.types.ts 保持一致 */
export interface HealthStatus {
  status: 'ok'
  service: string
  version: string
  timestamp: string
}