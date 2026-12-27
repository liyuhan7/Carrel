import type { NoteBlock } from './contracts'
import type { SourceStatusInput } from './sourceStatus'

export type NoteOrigin = 'AI 回答' | '课件摘录' | '参考资料' | '关联笔记'

// Capture links start on the first inserted block. Inline page links can point
// to the same block as the answer, which must not be labelled a direct quote.
export function originsByOffset (noteId: string, blocks: NoteBlock[], input: SourceStatusInput) {
  const offsets = new Map(blocks.map(block => [block.blockId, block.from]))
  const origins = new Map<number, NoteOrigin>()
  for (const link of Object.values(input.links)) {
    const from = input.anchors[link.fromAnchorId]
    const to = input.anchors[link.toAnchorId]
    if (!from || !to || input.resources[from.resourceId]?.sourceId !== noteId) continue
    const selector = from.accepted.selector
    if (selector.type !== 'note-block') continue
    const offset = offsets.get(selector.blockId)
    if (offset === undefined) continue
    const target = input.resources[to.resourceId]?.kind
    if (target === 'conversation') origins.set(offset, 'AI 回答')
    else if (target === 'document' && origins.get(offset) !== 'AI 回答') {
      origins.set(offset, link.relation === 'quotes' ? '课件摘录' : '参考资料')
    } else if (target === 'note' && !origins.has(offset)) origins.set(offset, '关联笔记')
  }
  return origins
}

export function readingCue (text: string, origin?: NoteOrigin) {
  const raw = text.trim()
  const marker = raw.match(/^\*\*(AI 总结|我的理解|问题|答案|我的疑问)\*\*/)?.[1]
  const cover = !/^(?:#{1,6}\s|---$|\*\*\*$)/.test(raw) &&
    !/^(?:\[[^\]]+\]\(csref:[^\s)]+\)\s*)+$/.test(raw) &&
    !/^\*\*(问题|我的疑问)\*\*/.test(raw) &&
    !/^\*\*(AI 总结|我的理解)\*\*$/.test(raw)
  return { marker, origin: marker ? undefined : origin, cover }
}

export function reflectionMarkdown (text: string) {
  return text.trim() ? '**我的理解**\n\n' + text.trim() : ''
}
