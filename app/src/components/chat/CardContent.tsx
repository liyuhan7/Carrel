import { useMemo } from 'react'
import type { Citation, DocManifestEntry } from '../../types'
import type { citationIndex } from '../../lib/citations'
import type { CardProgress } from '../../lib/learningCards'
import { intelligentUiToMarkdown, type IntelligentUiBlock } from '../../lib/intelligentUi'
import { renderAnswer, renderAnswerInline } from '../../lib/markdown'

type CitationIndex = ReturnType<typeof citationIndex>

export interface RenderContext {
  citations: Citation[]
  docRegistry: DocManifestEntry[]
  index: CitationIndex
  onCaptureMarkdown?: (markdown: string) => void
}

export function RichBlock ({ text, ctx }: { text: string; ctx: RenderContext }) {
  const html = useMemo(
    () => renderAnswer(text, ctx.citations, ctx.docRegistry, ctx.index),
    [text, ctx.citations, ctx.docRegistry, ctx.index]
  )
  return <div className="iui-rich" dangerouslySetInnerHTML={{ __html: html }} />
}

export function RichInline ({ text, ctx }: { text: string; ctx: RenderContext }) {
  const html = useMemo(
    () => renderAnswerInline(text, ctx.citations, ctx.docRegistry, ctx.index),
    [text, ctx.citations, ctx.docRegistry, ctx.index]
  )
  return <span dangerouslySetInnerHTML={{ __html: html }} />
}

export function CaptureCardButton ({ spec, onCapture, progress }: { spec: IntelligentUiBlock; progress?: CardProgress; onCapture?: (md: string) => void }) {
  if (!onCapture) return null
  return (
    <button
      type="button"
      className="iui-card-action"
      title="将此卡片整理到笔记"
      onClick={() => onCapture(intelligentUiToMarkdown(spec, progress))}
    >
      收入笔记
    </button>
  )
}
