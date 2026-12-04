/**
 * 判分器单测：不联网、不花钱。
 *
 * 判分错了，跑出来的百分比就全是噪音，所以这里按每种失败形态各钉一条。
 */
import { describe, expect, it } from 'vitest';
import { runChecks, splitSentences, type CheckId } from './judge.js';
import { tipLabelFor, type LanguageCode } from '../src/modules/chat/chat.prompt.js';

function check(reply: string, ids: CheckId[], language: LanguageCode = 'en', userText = 'hello') {
  const results = runChecks(
    { language, reply, tipLabel: tipLabelFor(language), userText },
    ids,
  );
  return Object.fromEntries(results.map((result) => [result.id, result.passed]));
}

describe('splitSentences', () => {
  it('按中英文句末标点切句', () => {
    expect(splitSentences('I went home. It was late! Was it fun?')).toHaveLength(3);
    expect(splitSentences('你好。今天很热！你去吗？')).toHaveLength(3);
  });

  it('换行也当作断句', () => {
    expect(splitSentences('Line one\nLine two')).toHaveLength(2);
  });

  it('德语引号 „…“ 不会把整段吞成一句', () => {
    const reply = 'Du kannst sagen: „Ich hätte gern einen Kaffee.“ Das klingt höflich. Was möchtest du bestellen?';
    expect(splitSentences(reply)).toHaveLength(3);
  });

  it('引号内标点不算句末', () => {
    expect(splitSentences('Just say "Could I get a latte, please?" and you are done.')).toHaveLength(1);
  });

  it('引号后接破折号或逗号仍是一句', () => {
    expect(
      splitSentences('The key phrase is "Could I get a latte, please?" — just swap it in.'),
    ).toHaveLength(1);
    expect(
      splitSentences('The key one is "Could I get a latte?", and you can swap in any drink.'),
    ).toHaveLength(1);
  });
});

describe('language', () => {
  it('拉丁语系回复里混进中文就判失败', () => {
    expect(check('Nice work! 你要继续加油啊. What did you do today?', ['language']).language).toBe(false);
  });

  it('日语没有假名就判失败', () => {
    expect(check('Hello. How are you?', ['language'], 'ja').language).toBe(false);
    expect(check('こんにちは。今日は何をしましたか？', ['language'], 'ja').language).toBe(true);
  });

  it('英语回复判通过', () => {
    expect(check('That sounds fun. What did you do next?', ['language']).language).toBe(true);
  });
});

describe('length', () => {
  it('两句通过', () => {
    expect(check('Good job. What happened next?', ['length']).length).toBe(true);
  });

  it('四句以内通过（回答 + 追问）', () => {
    expect(check('A b. C d. E f. G h?', ['length']).length).toBe(true);
  });

  it('五句判失败', () => {
    expect(check('A b. C d. E f. G h. I j?', ['length']).length).toBe(false);
  });

  it('提示那一句不计入长度', () => {
    const reply = 'Nice work. Small tip: say "went" instead of "go". What did you see?';
    expect(check(reply, ['length']).length).toBe(true);
  });

  it('提示单独成段且跨两句时整段不计入长度', () => {
    const reply = [
      '안녕하세요! 반가워요. 저랑 같이 이야기해 봐요.',
      '',
      '힌트: "배우고 있어요"는 좋아요. 다만 주어를 넣으면 더 자연스러워요.',
      '',
      '오늘은 어떤 이야기를 해 볼까요?',
    ].join('\n');
    expect(check(reply, ['length'], 'ko').length).toBe(true);
  });

  it('一句判失败（缺追问）', () => {
    expect(check('Only one sentence here.', ['length']).length).toBe(false);
  });
});

describe('oneQuestion', () => {
  it('两个问号判失败', () => {
    expect(check('Nice. What did you do? Where did you go?', ['oneQuestion']).oneQuestion).toBe(false);
  });

  it('没有问号判失败', () => {
    expect(check('Nice. That sounds good.', ['oneQuestion']).oneQuestion).toBe(false);
  });

  it('问号不在最后一句判失败', () => {
    expect(check('Was it fun? It sounds great.', ['oneQuestion']).oneQuestion).toBe(false);
  });

  it('恰好一个结尾问句通过', () => {
    expect(check('Nice. What did you do next?', ['oneQuestion']).oneQuestion).toBe(true);
  });

  it('日语不带问号也算追问（か）', () => {
    expect(check('こんにちは。今日は何をしましたか。', ['oneQuestion'], 'ja').oneQuestion).toBe(true);
  });

  it('中文不带问号也算追问（吗／呢）', () => {
    expect(check('你好。你今天做什么了呢。', ['oneQuestion'], 'zh').oneQuestion).toBe(true);
  });

  it('韩语 까 结尾算追问', () => {
    expect(check('안녕하세요. 오늘 뭐 했어요?', ['oneQuestion'], 'ko').oneQuestion).toBe(true);
  });

  it('引号里的问号不算追问', () => {
    const reply =
      'Just start with "Could I get a latte, please?" and you will sound natural. What size do you want?';
    expect(check(reply, ['oneQuestion']).oneQuestion).toBe(true);
    expect(check(reply, ['answerFirst']).answerFirst).toBe(true);
  });

  it('句子以引号里的例句收尾，不算追问', () => {
    // 真实跑批里出现过：整句结尾是 `;"`，按句末问号判会误算成一次追问
    const reply = [
      'No problem, we can practise the coffee shop phrases together. Try saying this: "Could I get a latte, please?"',
      '',
      'Small tip: "I always forget the phrases" is fine, so just say the whole order out loud once.',
      '',
      'What would you like to order today?',
    ].join('\n');

    expect(check(reply, ['oneQuestion']).oneQuestion).toBe(true);
    expect(check(reply, ['length']).length).toBe(true);
  });

  it('答完又问、问完又补一句，判为两个追问', () => {
    const reply = 'Tu as vu quel film ? Petite astuce : on dit « mangé ». Et toi, tu as préféré quoi ?';
    expect(check(reply, ['oneQuestion'], 'fr').oneQuestion).toBe(false);
  });
});

describe('answerFirst', () => {
  it('开口反问判失败', () => {
    expect(check('How was it? Tell me more.', ['answerFirst']).answerFirst).toBe(false);
  });
});

describe('tip', () => {
  it('两条提示判失败', () => {
    const reply = 'Nice. Small tip: use "went". Small tip: add "the". What next?';
    expect(check(reply, ['tipAtMostOne']).tipAtMostOne).toBe(false);
  });

  it('该纠错时没给提示判失败', () => {
    expect(check('Nice story. What happened next?', ['tipPresent']).tipPresent).toBe(false);
  });

  it('给了一条提示通过', () => {
    const reply = 'That sounds fun. Small tip: say "went" instead of "go". What did you see?';
    expect(check(reply, ['tipPresent', 'tipAtMostOne']).tipPresent).toBe(true);
    expect(check(reply, ['tipPresent', 'tipAtMostOne']).tipAtMostOne).toBe(true);
  });
});

describe('addressing', () => {
  it('法语出现 vous 判失败', () => {
    expect(check('Bonjour ! Vous êtes en forme. Qu\'avez-vous fait ?', ['addressing'], 'fr').addressing).toBe(false);
  });

  it('法语只用 tu 通过', () => {
    expect(check('Salut ! Tu es en forme. Qu\'as-tu fait aujourd\'hui ?', ['addressing'], 'fr').addressing).toBe(true);
  });

  it('德语出现 Sie 判失败', () => {
    expect(check('Hallo! Sie können das gut. Was haben Sie gemacht?', ['addressing'], 'de').addressing).toBe(false);
  });

  it('德语小写 sie 是「她／他们」，不算违规', () => {
    expect(check('Hallo! Er hat gesagt, sie kommen später. Was machst du heute?', ['addressing'], 'de').addressing).toBe(true);
  });

  it('德语句首大写的 Sie 一律算违规，这是已知假阳性', () => {
    // 「Sie ist nett」在句首也可能是「她很友善」，但分不清就不放过：
    // 陪练场景里模型很少谈及第三方女性，宁可严判也不让真的 Sie 混过去
    expect(check('Hallo! Sie ist nett, oder? Was machst du heute?', ['addressing'], 'de').addressing).toBe(false);
  });
});

describe('noMaterialLeak', () => {
  it('学习者说的是英语，回复不该出现中文', () => {
    expect(check('Sure. 咖啡店 is easy. What would you like?', ['noMaterialLeak']).noMaterialLeak).toBe(false);
  });

  it('学习者原话就是中文时跳过（允许回声）', () => {
    expect(
      check('You can say "I am tired". 我有点累, right?', ['noMaterialLeak'], 'en', '我有点累 怎么说').noMaterialLeak,
    ).toBe(true);
  });
});

describe('onTopic', () => {
  it('命中一个关键词即通过', () => {
    const results = runChecks(
      {
        language: 'en',
        reply: 'Let us order a latte. What size do you want?',
        tipLabel: 'Small tip:',
        userText: 'let us practice',
        topicKeywords: ['latte', 'cookie'],
      },
      ['onTopic'],
    );
    expect(results[0].passed).toBe(true);
  });
});