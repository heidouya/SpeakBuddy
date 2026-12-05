/** 角色扮演情景卡，与后端 scenarios.data.ts 的 ScenarioCard 对齐 */
export interface ScenarioCard {
  id: string
  title: string
  situation: string
  learnerRole: string
  buddyRole: string
  goal: string
}
