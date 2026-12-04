import { describe, expect, it } from 'vitest';
import { detectTextLanguage } from './language-detect.js';

describe('detectTextLanguage', () => {
  it('识别中文材料', () => {
    expect(detectTextLanguage('咖啡店点单对话：顾客想要一杯拿铁，店员确认是否加糖。')).toBe('zh');
  });

  it('识别日语材料', () => {
    expect(detectTextLanguage('カフェでコーヒーを注文する会話です。店員と客が話しています。')).toBe('ja');
  });

  it('识别以汉字为主的日语材料（含少量假名）', () => {
    expect(detectTextLanguage('本日は会議室で打ち合わせを行います。資料を準備しました。')).toBe('ja');
  });

  it('识别韩语材料', () => {
    expect(detectTextLanguage('카페에서 커피를 주문하는 대화입니다. 손님과 점원이 이야기합니다.')).toBe('ko');
  });

  it('识别英文材料', () => {
    expect(
      detectTextLanguage('Coffee shop lesson: ordering a latte. Customer asks for oat milk.'),
    ).toBe('latin');
  });

  it('识别法语、德语材料也归为拉丁字母语言', () => {
    expect(detectTextLanguage("Bonjour, je voudrais un café s'il vous plaît.")).toBe('latin');
    expect(detectTextLanguage('Guten Tag, ich möchte einen Kaffee bestellen, bitte.')).toBe('latin');
  });

  it('纯数字或符号返回 unknown', () => {
    expect(detectTextLanguage('123 456 789 !!! ---')).toBe('unknown');
  });

  it('空文本返回 unknown', () => {
    expect(detectTextLanguage('')).toBe('unknown');
  });
});