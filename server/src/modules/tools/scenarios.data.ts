/** 内置情景卡片：角色扮演工作流的起点。文案先用中性描述，落地对话时由模型翻成练习语种。 */
export interface ScenarioCard {
  /** 情景标识，和 topic 关键词对应用 */
  id: string;
  /** 情景名称（中性描述，不绑定具体语种） */
  title: string;
  /** 场景背景 */
  situation: string;
  /** 学习者在情景里扮演谁 */
  learnerRole: string;
  /** Buddy 在情景里扮演谁 */
  buddyRole: string;
  /** 这轮情景要达成的小目标 */
  goal: string;
  /** 用来和学习者原话话题匹配的关键词（小写） */
  keywords: string[];
}

export const SCENARIO_CARDS: ScenarioCard[] = [
  {
    id: 'cafe',
    title: 'Ordering coffee',
    situation: 'The learner walks into a café and orders a drink and a snack.',
    learnerRole: 'Customer',
    buddyRole: 'Barista',
    goal: 'Order clearly, ask about a menu item, and pay.',
    keywords: ['coffee', 'café', 'cafe', 'drink', 'coffee shop', '点咖啡', '咖啡'],
  },
  {
    id: 'directions',
    title: 'Asking for directions',
    situation: 'The learner is lost and asks a passer-by how to reach a place.',
    learnerRole: 'Visitor',
    buddyRole: 'Passer-by',
    goal: 'Ask where to go, follow simple directions, and confirm the route.',
    keywords: ['direction', 'way', 'street', 'map', '问路', '路', '怎么走'],
  },
  {
    id: 'interview',
    title: 'Job interview',
    situation: 'The learner introduces themselves and talks about their experience in an interview.',
    learnerRole: 'Candidate',
    buddyRole: 'Interviewer',
    goal: 'Give a short self-introduction and answer two simple questions.',
    keywords: ['interview', 'job', 'work', 'resume', '面试', '工作', '简历'],
  },
  {
    id: 'shopping',
    title: 'Shopping for clothes',
    situation: 'The learner looks for an item, asks about size and price.',
    learnerRole: 'Shopper',
    buddyRole: 'Shop assistant',
    goal: 'Ask about size, color and price, then decide whether to buy.',
    keywords: ['shop', 'buy', 'size', 'price', 'clothes', '购物', '买', '尺码', '价格'],
  },
  {
    id: 'smalltalk',
    title: 'Weekend small talk',
    situation: 'Two friends catch up about their weekend plans.',
    learnerRole: 'Friend',
    buddyRole: 'Friend',
    goal: 'Say what you did or plan to do, then ask the friend about theirs.',
    keywords: ['weekend', 'free time', 'hobby', 'holiday', '周末', '爱好', '空闲'],
  },
];

/** 按话题关键词挑一张卡；没匹配上就退回日常闲聊卡片 */
export function matchScenario(topic: string): ScenarioCard {
  const haystack = topic.trim().toLowerCase();
  if (haystack) {
    const matched = SCENARIO_CARDS.find((card) =>
      card.keywords.some((keyword) => haystack.includes(keyword)),
    );
    if (matched) {
      return matched;
    }
  }
  return SCENARIO_CARDS[SCENARIO_CARDS.length - 1];
}
