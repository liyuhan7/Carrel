import { memo, useMemo, useState } from 'react'
import 'katex/dist/katex.min.css'
import 'highlight.js/styles/github.css'
import type { Citation, DocManifestEntry } from '../../types'
import type { citationIndex } from '../../lib/citations'
import { cardPolicy, type CardPolicy } from '../../lib/cardPolicy'
import { highlightCodeHtml, normalizeCodeLanguage } from '../../lib/highlight'
import { parseMessageSegments } from '../../lib/intelligentUi'
import { extractTrailingPromptForm, questionDeck, type LearningProgress, type CardProgress } from '../../lib/learningCards'
import { renderAnswer } from '../../lib/markdown'
import { stripCiteLines } from '../../lib/verify'
import { IntelligentUiWidget, PendingUiCard } from './IntelligentUiWidgets'
import './intelligentUi.css'

type CitationIndex = ReturnType<typeof citationIndex>

function CodeBlock ({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false)
  const normalized = normalizeCodeLanguage(language)
  const highlighted = useMemo(() => highlightCodeHtml(code, normalized), [code, normalized])

  const copy = () => {
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    }).catch(() => {})
  }

  return (
    <div className="ai-code-block">
      <div className="ai-code-head" data-lang={normalized || '代码'}>
        <button type="button" className="ai-code-copy" onClick={copy}>
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="hljs">
        <code
          className={normalized ? `language-${normalized}` : undefined}
          dangerouslySetInnerHTML={{ __html: highlighted }}
        />
      </pre>
    </div>
  )
}

function MarkdownSegment ({
  content,
  citations,
  docRegistry,
  index
}: {
  content: string
  citations: Citation[]
  docRegistry: DocManifestEntry[]
  index: CitationIndex
}) {
  const html = useMemo(
    () => renderAnswer(content, citations, docRegistry, index),
    [content, citations, docRegistry, index]
  )
  return <div className="msg-md-segment" dangerouslySetInnerHTML={{ __html: html }} />
}

export const MessageContent = memo(function MessageContent ({
  content,
  isUser, question, policy, progress, onProgress, onAsk,
  isStreaming,
  citations,
  docRegistry,
  index,
  onCaptureCard
}: {
  content: string
  isUser: boolean
  question?: string
  policy?: CardPolicy
  progress?: LearningProgress
  onProgress: (i: number, value: CardProgress) => void
  onAsk?: (text: string) => Promise<boolean>
  isStreaming: boolean
  citations: Citation[]
  docRegistry: DocManifestEntry[]
  index: CitationIndex
  onCaptureCard?: (fence: string) => void
}) {
  const cleaned = useMemo(() => stripCiteLines(content), [content])
  const segments = useMemo(() => {
    if (isUser) return [{ kind: 'markdown' as const, content: cleaned }]
    const smartAllowed = !isStreaming && Boolean(question) && cardPolicy(question!, true).limit > 0
    if (smartAllowed) {
      const spec = questionDeck(cleaned)
      if (spec) return [{ kind: 'ui' as const, spec }]
    }
    const parsed = parseMessageSegments(cleaned, isStreaming, policy)
    if (smartAllowed && !parsed.some((seg) => seg.kind === 'ui' && seg.spec.type === 'prompt-form')) {
      const last = parsed.at(-1)
      if (last?.kind === 'markdown') {
        const extracted = extractTrailingPromptForm(last.content)
        if (extracted) {
          const next = parsed.slice(0, -1)
          if (extracted.body) next.push({ kind: 'markdown', content: extracted.body })
          next.push({ kind: 'ui', spec: extracted.spec })
          return next
        }
      }
    }
    return parsed
  }, [cleaned, isUser, isStreaming, policy, question])
  let ordinal = 0

  return (
    <>
      {segments.map((segment, idx) => {
        if (segment.kind === 'markdown') {
          return (
            <MarkdownSegment
              key={`md-${idx}`}
              content={segment.content}
              citations={citations}
              docRegistry={docRegistry}
              index={index}
            />
          )
        }
        if (segment.kind === 'code') {
          return <CodeBlock key={`code-${idx}`} language={segment.language} code={segment.code} />
        }
        if (segment.kind === 'ui-pending') {
          return <PendingUiCard key={`pending-${idx}`} uiType={segment.uiType} />
        }
        const card = ordinal++
        return (
          <IntelligentUiWidget
            key={`ui-${idx}-${segment.spec.type}`}
            spec={segment.spec}
            progress={progress?.[card]}
            onProgress={value => onProgress(card, value)}
            onAsk={onAsk}
            citations={citations}
            docRegistry={docRegistry}
            index={index}
            onCaptureCard={isStreaming ? undefined : onCaptureCard}
          />
        )
      })}
    </>
  )
})
