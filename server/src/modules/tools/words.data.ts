/**
 * 本地词表：`lookup_word` 的第一层，也是离线可用的一层。
 *
 * 刻意只收「学习者真会卡住」的词，不收词典规模的量：这里的每条都要人工写过例句，
 * 拼数量没有意义。查不到就走降级路径（把释义交还给模型自己给），
 * 而不是去接一个外部词典 API——那会让每次查词多一次外网依赖。
 *
 * 字段口径：
 * - `meanings` 用中文，因为学习者多半是用中文问「这个词啥意思」；
 * - `examples` 每条都要带译文，模型会照着这个格式给例句；
 * - `forms` 收常见变形，`readings` 收假名 / 读音，两者都能被查到。
 */
export interface WordEntry {
  word: string;
  /** 词条所属语种，和练习语种同一套取值 */
  language: 'en' | 'ja' | 'ko' | 'fr' | 'de';
  /** 读音：日语假名、罗马音之类；英语可留空 */
  readings?: string[];
  /** 中文释义，一行一个义项，最多两三个 */
  meanings: string[];
  examples: Array<{ text: string; translation: string }>;
  /** 变形或固定搭配，查这些也能命中同一词条 */
  forms?: string[];
}

export const WORD_ENTRIES: WordEntry[] = [
  {
    word: 'look',
    language: 'en',
    meanings: ['看，瞧', '看起来，显得'],
    examples: [
      { text: 'You look tired today.', translation: '你今天看起来很累。' },
      { text: 'Look at the board, please.', translation: '请看黑板。' },
    ],
    forms: ['looks', 'looked', 'looking'],
  },
  {
    word: 'get',
    language: 'en',
    meanings: ['得到，拿到', '变得', '到达'],
    examples: [
      { text: 'I got your message.', translation: '我收到你的消息了。' },
      { text: 'It gets cold at night.', translation: '晚上会变冷。' },
    ],
    forms: ['gets', 'got', 'gotten', 'getting'],
  },
  {
    word: 'take',
    language: 'en',
    meanings: ['拿走，带走', '花费（时间）', '乘坐'],
    examples: [
      { text: 'It takes ten minutes by bus.', translation: '坐公交要十分钟。' },
      { text: 'Take an umbrella with you.', translation: '带把伞走吧。' },
    ],
    forms: ['takes', 'took', 'taken', 'taking'],
  },
  {
    word: 'make',
    language: 'en',
    meanings: ['做，制作', '使得，让'],
    examples: [
      { text: 'She made me laugh.', translation: '她把我逗笑了。' },
      { text: 'Let’s make a plan.', translation: '我们定个计划吧。' },
    ],
    forms: ['makes', 'made', 'making'],
  },
  {
    word: 'quite',
    language: 'en',
    meanings: ['相当，颇', '（not quite）差一点，不完全'],
    examples: [
      { text: 'The film was quite good.', translation: '这电影挺不错的。' },
      { text: 'I’m not quite ready.', translation: '我还没完全准备好。' },
    ],
  },
  {
    word: 'actually',
    language: 'en',
    meanings: ['其实，实际上（常用来纠正或补充）'],
    examples: [
      { text: 'Actually, I’ve never been there.', translation: '其实我没去过那儿。' },
    ],
  },
  {
    word: 'borrow',
    language: 'en',
    meanings: ['借入（从别人那里借来）；借出是 lend'],
    examples: [
      { text: 'Can I borrow your pen?', translation: '我能借你的笔用一下吗？' },
    ],
  },
  {
    word: 'suggest',
    language: 'en',
    meanings: ['建议，提议'],
    examples: [
      { text: 'I suggest we leave early.', translation: '我建议我们早点走。' },
    ],
    forms: ['suggests', 'suggested', 'suggesting'],
  },
  {
    word: 'afford',
    language: 'en',
    meanings: ['负担得起（钱或时间）'],
    examples: [
      { text: 'I can’t afford a new laptop.', translation: '我买不起新笔记本。' },
    ],
    forms: ['affords', 'afforded', 'affording'],
  },
  {
    word: 'hang out',
    language: 'en',
    meanings: ['一起消磨时间，闲逛'],
    examples: [
      { text: 'We hang out on weekends.', translation: '我们周末一起玩。' },
    ],
    forms: ['hanging out', 'hung out'],
  },
  {
    word: 'figure out',
    language: 'en',
    meanings: ['弄明白，想清楚'],
    examples: [
      { text: 'I can’t figure out this word.', translation: '我搞不懂这个词。' },
    ],
    forms: ['figured out', 'figuring out'],
  },
  {
    word: 'used to',
    language: 'en',
    meanings: ['过去常常（现在不再）'],
    examples: [
      { text: 'I used to walk to school.', translation: '我以前走路去上学。' },
    ],
  },
  {
    word: '頑張る',
    language: 'ja',
    readings: ['がんばる', 'ganbaru'],
    meanings: ['努力，加油，坚持'],
    examples: [
      { text: '試験、頑張ってね。', translation: '考试加油啊。' },
    ],
    forms: ['がんばる', '頑張って', '頑張ります'],
  },
  {
    word: '大丈夫',
    language: 'ja',
    readings: ['だいじょうぶ', 'daijoubu'],
    meanings: ['没关系，不要紧', '（问句里）还好吗'],
    examples: [
      { text: '大丈夫ですか。', translation: '你还好吗？' },
      { text: 'はい、大丈夫です。', translation: '嗯，没事。' },
    ],
    forms: ['だいじょうぶ'],
  },
  {
    word: '面倒くさい',
    language: 'ja',
    readings: ['めんどうくさい', 'mendokusai'],
    meanings: ['麻烦，懒得弄'],
    examples: [
      { text: '掃除は面倒くさい。', translation: '打扫卫生好麻烦。' },
    ],
    forms: ['めんどうくさい', '面倒'],
  },
  {
    word: 'お疲れ様',
    language: 'ja',
    readings: ['おつかれさま', 'otsukaresama'],
    meanings: ['辛苦了（下班、收工时打招呼）'],
    examples: [
      { text: 'お疲れ様でした。', translation: '辛苦你了。' },
    ],
  },
  {
    word: '遠慮',
    language: 'ja',
    readings: ['えんりょ', 'enryo'],
    meanings: ['客气，顾虑；「遠慮しないで」= 别客气'],
    examples: [
      { text: '遠慮しないで食べてね。', translation: '别客气，多吃点。' },
    ],
    forms: ['えんりょ', '遠慮しない'],
  },
  {
    word: '気になる',
    language: 'ja',
    readings: ['きになる', 'kininaru'],
    meanings: ['在意，放心不下', '（对某人某事）有兴趣'],
    examples: [
      { text: 'その話が気になる。', translation: '那件事让我挺在意的。' },
    ],
    forms: ['きになる'],
  },
  {
    word: '눈치',
    language: 'ko',
    meanings: ['眼色，察言观色的能力'],
    examples: [
      { text: '눈치가 빠르네요.', translation: '你察言观色挺快的。' },
    ],
    forms: ['눈치가', '눈치를'],
  },
  {
    word: '어색하다',
    language: 'ko',
    meanings: ['尴尬，不自然，生疏'],
    examples: [
      { text: '처음엔 좀 어색했어요.', translation: '一开始有点尴尬。' },
    ],
    forms: ['어색해요', '어색했습니다'],
  },
  {
    word: '괜찮다',
    language: 'ko',
    meanings: ['没关系，还好，不错'],
    examples: [
      { text: '저는 괜찮아요.', translation: '我没事。' },
    ],
    forms: ['괜찮아요', '괜찮습니다'],
  },
  {
    word: '정신없다',
    language: 'ko',
    meanings: ['忙得晕头转向，手忙脚乱'],
    examples: [
      { text: '오늘 너무 정신없었어요.', translation: '今天忙得团团转。' },
    ],
    forms: ['정신없어요', '정신없었어요'],
  },
  {
    word: 'rater',
    language: 'fr',
    meanings: ['错过（车、机会）', '搞砸，没做成'],
    examples: [
      { text: 'J’ai raté le bus.', translation: '我没赶上公交。' },
      { text: 'Tu as raté ton examen ?', translation: '你考试没考过？' },
    ],
    forms: ['raté', 'ratée', 'rate', 'ratés'],
  },
  {
    word: 'se débrouiller',
    language: 'fr',
    meanings: ['应付得来，自己想办法解决'],
    examples: [
      { text: 'Ne t’inquiète pas, je me débrouille.', translation: '别担心，我自己能搞定。' },
    ],
    forms: ['débrouiller', 'débrouille', 'débrouillé'],
  },
  {
    word: 'du coup',
    language: 'fr',
    meanings: ['所以，于是（口语里极常用，连接结果）'],
    examples: [
      { text: 'Il pleuvait, du coup on est restés à la maison.', translation: '下雨了，所以我们待在家里。' },
    ],
  },
  {
    word: 'quand même',
    language: 'fr',
    meanings: ['还是，仍然（表示让步或强调）'],
    examples: [
      { text: 'C’est cher, mais je l’achète quand même.', translation: '是有点贵，但我还是买了。' },
    ],
  },
  {
    word: 'Feierabend',
    language: 'de',
    meanings: ['下班，收工（der Feierabend）'],
    examples: [
      { text: 'Ich habe endlich Feierabend.', translation: '我终于下班了。' },
    ],
  },
  {
    word: 'gemütlich',
    language: 'de',
    meanings: ['舒适惬意的，悠闲的'],
    examples: [
      { text: 'Das Café ist total gemütlich.', translation: '这家咖啡馆特别舒服。' },
    ],
    forms: ['gemütliche', 'gemütlichen'],
  },
  {
    word: 'Lust haben',
    language: 'de',
    meanings: ['有兴趣，想做（auf etwas Lust haben）'],
    examples: [
      { text: 'Hast du Lust, heute Abend ins Kino zu gehen?', translation: '今晚想去看电影吗？' },
    ],
    forms: ['lust', 'Lust'],
  },
  {
    word: 'doch',
    language: 'de',
    meanings: ['（反驳否定时）偏要，明明', '（回答否定问句时）是的'],
    examples: [
      { text: 'Kommst du nicht mit? – Doch!', translation: '你不一起来吗？——来的！' },
    ],
  },
];