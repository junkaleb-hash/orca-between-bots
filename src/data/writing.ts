// Tells which language a text is written in, which decides on the rules it is read by. The language
// of the panel has no say in that.

export type Writing = 'zh' | 'ja' | 'en'

/** Characters of simplified Chinese that Japanese writes in another way. */
const SIMPLIFIED = /[这们吗说还给让么个为时开关过发请问题样从边实现应该轮对测试运动仅]/
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const HAN = /\p{Script=Han}/u

/** Chinese whenever that is possible; "en" is any text without Chinese characters or kana. */
export function writingOf(text: string): Writing {
  if (SIMPLIFIED.test(text)) return 'zh'
  if (JAPANESE.test(text)) return 'ja'
  return HAN.test(text) ? 'zh' : 'en'
}
