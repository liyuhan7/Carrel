import { useMemo } from 'react'
import type { Citation, DocManifestEntry } from '../../types'
import type { citationIndex } from '../../lib/citations'
import type { IntelligentUiBlock } from '../../lib/intelligentUi'
import { renderAnswer, renderAnswerInline, renderNote, renderNoteInline } from '../../lib/markdown'

type CitationIndex = ReturnType<typeof citationIndex>

export interface RenderContext {
  mode?: 'chat' | 'note' | 'print'
  citations: Citation[]
  docRegistry: DocManifestEntry[]
  index?: CitationIndex
  noteEnv?: Record<string, unknown>
  onCaptureCard?: (fence: string) => void
}

export function RichBlock ({ text, ctx }: { text: string; ctx: RenderContext }) {
  const html = useMemo(
    () => (ctx.mode === 'note' || ctx.mode === 'print')
      ? renderNote(text, ctx.noteEnv)
      : renderAnswer(text, ctx.citations, ctx.docRegistry, ctx.index),
    [text, ctx.mode, ctx.noteEnv, ctx.citations, ctx.docRegistry, ctx.index]
  )
  return <div className="iui-rich" dangerouslySetInnerHTML={{ __html: html }} />
}

export function RichInline ({ text, ctx }: { text: string; ctx: RenderContext }) {
  const html = useMemo(
    () => (ctx.mode === 'note' || ctx.mode === 'print')
      ? renderNoteInline(text, ctx.noteEnv)
      : renderAnswerInline(text, ctx.citations, ctx.docRegistry, ctx.index),
    [text, ctx.mode, ctx.noteEnv, ctx.citations, ctx.docRegistry, ctx.index]
  )
  return <span dangerouslySetInnerHTML={{ __html: html }} />
}

export function CaptureCardButton ({ spec, onCapture }: { spec: IntelligentUiBlock; onCapture?: (fence: string) => void }) {
  if (!onCapture || spec.type === 'prompt-form') return null
  return (
    <button
      type="button"
      className="iui-card-action"
      title="将此卡片收入笔记"
      onClick={() => onCapture('```carrel-ui\n' + JSON.stringify(spec) + '\n```')}
    >
      收入笔记
    </button>
  )
}
