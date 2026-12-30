import type MarkdownIt from 'markdown-it'

const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}]/u
const CJK_PUNCT = /[\u3001-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65\ufe10-\ufe1f\ufe30-\ufe6f\u2014\u2018\u2019\u201c\u201d\u2026\u00b7]/
const OPEN_PUNCT = /[\p{Ps}\p{Pi}]/u
const CLOSE_PUNCT = /[\p{Pe}\p{Pf}]/u
const WHITESPACE = /[\s\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/

function charBefore (src: string, pos: number): string {
  if (pos <= 0) return ' '
  const lo = src.charCodeAt(pos - 1)
  if ((lo & 0xfc00) === 0xdc00 && pos >= 2) {
    const hi = src.charCodeAt(pos - 2)
    if ((hi & 0xfc00) === 0xd800) return src.slice(pos - 2, pos)
  }
  return src[pos - 1]
}

function charAt (src: string, pos: number, max: number): string {
  if (pos >= max) return ' '
  const hi = src.charCodeAt(pos)
  if ((hi & 0xfc00) === 0xd800 && pos + 1 < max) {
    const lo = src.charCodeAt(pos + 1)
    if ((lo & 0xfc00) === 0xdc00) return src.slice(pos, pos + 2)
  }
  return src[pos]
}

/**
 * Enable CJK-adjacent flanking for multi-character emphasis and strikethrough
 * delimiters (`**`, `***`, `~~`), leaving single `*`, `_`, and non-CJK rules
 * at standard CommonMark.
 */
export function cjkFriendlyEmphasis (md: MarkdownIt): void {
  const BaseState = md.inline.State
  class CjkStateInline extends BaseState {
    override scanDelims (start: number, canSplitWord: boolean) {
      const scanned = super.scanDelims(start, canSplitWord)
      if (!canSplitWord || scanned.length < 2 || (scanned.can_open && scanned.can_close)) return scanned

      const prev = charBefore(this.src, start)
      const next = charAt(this.src, start + scanned.length, this.posMax)
      let { can_open, can_close } = scanned

      if (!can_open && !WHITESPACE.test(next) && !CLOSE_PUNCT.test(next)) {
        if (CJK_CHAR.test(prev) || CJK_PUNCT.test(next)) {
          can_open = true
        }
      }
      if (!can_close && !WHITESPACE.test(prev) && !OPEN_PUNCT.test(prev)) {
        if (CJK_CHAR.test(next) || CJK_PUNCT.test(prev)) {
          can_close = true
        }
      }

      return { can_open, can_close, length: scanned.length }
    }
  }
  md.inline.State = CjkStateInline
}
