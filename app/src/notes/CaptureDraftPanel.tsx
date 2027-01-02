// AI answer draft: the user edits the excerpt before anything reaches a note.
// Cancelling writes nothing; confirming inserts body and selected sources together.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store'
import { Select } from '../components/Select'
import { CaptureTarget, useCaptureTarget } from './CaptureTarget'
import { buildAnswerCaptureMarkdown, capturePlacement, sourceGroups, stripCiteMarkers } from './capture'
import { streamAnswerSummary, summaryFormats, summaryMarkdown, type SummaryFormat } from './answerSummary'
import type { CaptureDraft } from './contracts'
import { activeRoute, authReady, routeOf } from '../lib/providers'
import { renderNoteMarkdown } from '../lib/markdownDoc'
import { resolveNoteImageUrl } from './noteImageCache'
import { IntelligentUiWidget } from '../components/chat/IntelligentUiWidgets'
import type { IntelligentUiBlock } from '../lib/intelligentUi'
import type { CardProgress } from '../lib/learningCards'
import '../components/chat/intelligentUi.css'
import './noteReader.css'
import { useNoteUi } from './ui'
import './notes.css'
import './answerSummary.css'
import { useModalA11y } from '../lib/useModalA11y'

export function CaptureDraftPanel () {
  const draft = useNoteUi((s) => s.draft)
  // Portal outside the resizable AI pane so narrow layouts cannot clip the dialog.
  return draft ? createPortal(<DraftEditor key={draft.id} draft={draft} />, document.body) : null
}

function DraftEditor ({ draft }: { draft: CaptureDraft }) {
  const updateDraft = useNoteUi((s) => s.updateDraft)
  const closeDraft = useNoteUi((s) => s.closeDraft)
  const courseId = useStore(s => s.files.find(f => f.id === s.workspace.activeTab)?.courseId ?? null)
  const resources = useStore((s) => s.resources)
  const positions = useStore((s) => s.notePositions)
  const blocks = useStore((s) => s.noteBlocks)
  const insertCapture = useStore((s) => s.insertCapture)
  const flashInsert = useNoteUi((s) => s.flashInsert)
  const setFeedback = useNoteUi((s) => s.setFeedback)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [summarize, setSummarize] = useState(Boolean(draft.summarize))
  const [format, setFormat] = useState<SummaryFormat>('精简要点')
  const [instructions, setInstructions] = useState('')
  const [summary, setSummary] = useState<string | null>(null)
  const [reflection, setReflection] = useState('')
  const [excerptPreview, setExcerptPreview] = useState(true)
  const [summaryPreview, setSummaryPreview] = useState(true)
  const preview = summarize ? summaryPreview : excerptPreview
  const setPreview = summarize ? setSummaryPreview : setExcerptPreview
  const [partial, setPartial] = useState<string | null>(null)
  const generating = partial !== null
  const connections = useStore(s => s.connections)
  const activeModel = useStore(s => s.activeModel)
  const active = useMemo(() => activeRoute(connections, activeModel), [connections, activeModel])
  const ready = active && active.connection.protocol !== 'demo' && authReady(active.connection)
  const request = useRef<AbortController | null>(null)
  const instructionsRef = useRef<HTMLTextAreaElement>(null)
  const original = useRef(draft.content).current
  const passage = stripCiteMarkers(original)
  const dismiss = () => {
    if (busy) return
    if (request.current) request.current.abort()
    else closeDraft()
  }

  useModalA11y(true, dismiss)
  useEffect(() => () => { request.current?.abort() }, [])
  useEffect(() => { if (summarize) instructionsRef.current?.focus() }, [summarize])

  const generate = async () => {
    if (!active || !ready || request.current) return
    const controller = new AbortController()
    request.current = controller
    setError('')
    setPartial('')
    try {
      const result = await streamAnswerSummary(window.cs, routeOf(active.connection, active.model), passage,
        format, instructions, controller.signal, setPartial)
      if (!controller.signal.aborted) {
        setSummary(result)
        setSummaryPreview(true)
      }
    } catch (err) {
      setError(controller.signal.aborted ? '已停止总结，未写入笔记。' : (err as Error).message || '总结失败，请重试')
    } finally {
      request.current = null
      setPartial(null)
    }
  }

  const content = (summarize ? summary ?? '' : draft.content).trim()
  const resourceTitles: Record<string, string | undefined> = {}
  for (const { resourceId } of draft.sourceCandidates) {
    resourceTitles[resourceId] = draft.resourceTitles?.[resourceId] ?? resources[resourceId]?.title
  }
  const markdown = summarize ? summaryMarkdown(draft, content, reflection, resourceTitles) : buildAnswerCaptureMarkdown({
    content,
    candidates: draft.sourceCandidates,
    resourceTitles,
    docKeyToResourceId: draft.docKeyToResourceId
  })
  const choice = useCaptureTarget(draft.targetNoteId, targetNoteId => updateDraft({
    targetNoteId,
    placement: capturePlacement(positions[targetNoteId], blocks[targetNoteId] ?? [])
  }))
  const { target, newNote } = choice
  const placementAtPosition = capturePlacement(positions[draft.targetNoteId], blocks[draft.targetNoteId] ?? [])

  const insertDraft = async () => {
    if (busy || generating || !target) return
    if (!content || !markdown) {
      setError('草稿为空，先写一点内容')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await insertCapture({
        targetNoteId: draft.targetNoteId,
        newNote,
        placement: draft.placement,
        contentMarkdown: markdown,
        sourceCandidates: draft.sourceCandidates,
        operationId: draft.id
      })
      flashInsert(draft.targetNoteId, result.insertedBlockId, result.insertedRange.from, result.insertedRange.to)
      setFeedback({
        noteId: draft.targetNoteId,
        blockId: result.insertedBlockId,
        operationId: draft.id,
        label: `已加入《${target?.title || '笔记'}》`,
        at: Date.now()
      })
      closeDraft()
    } catch (err) {
      setError((err as Error).message || '插入失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="note-draft-backdrop" onMouseDown={(event) => { if (event.currentTarget === event.target && !summarize) dismiss() }}>
      <section className="note-draft answer-capture" role="dialog" aria-modal="true" aria-labelledby="capture-title">
        <div className="note-draft-head">
          <h2 id="capture-title">{summarize ? 'AI 总结加入到笔记' : '整理到笔记'}</h2>
          <div className="seg seg-small">
            {[false, true].map(value => (
              <button type="button" key={String(value)} aria-pressed={value === summarize} disabled={busy || generating}
                onClick={() => { setSummarize(value); setError('') }}>{value ? 'AI 总结' : '摘录原文'}</button>
            ))}
          </div>
        </div>

        <div className="note-draft-body">
          {summarize ? <>
            <details className="answer-source">
              <summary>{draft.excerpt ? '选中片段' : '回答原文'} · {passage.length} 字</summary>
              <div>{passage}</div>
            </details>
            <div className="answer-presets" role="group" aria-label="总结方式">
              {(Object.keys(summaryFormats) as SummaryFormat[]).map(option => (
                <button type="button" key={option} disabled={busy || generating} aria-pressed={format === option}
                  onClick={() => { setFormat(option); instructionsRef.current?.focus() }}>{option}</button>
              ))}
            </div>
            <textarea ref={instructionsRef} aria-label="总结要求" rows={2} disabled={busy || generating}
              value={instructions} onChange={e => setInstructions(e.target.value)}
              placeholder={format === '自定义' ? '填写总结要求' : '补充要求（可选）'} />
            <div className="answer-actions">
              <span className="hint">{ready ? active.model.displayName : '请先在聊天中选择在线模型'}</span>
              {generating ? <button type="button" className="btn btn-small" onClick={() => request.current?.abort()}>停止生成</button> :
                <button type="button" className="btn btn-primary btn-small"
                  disabled={!ready || busy || !passage || (format === '自定义' && !instructions.trim())}
                  onClick={() => void generate()}>{summary ? '重新生成' : '生成总结'}</button>}
            </div>
            {generating ? <div className="answer-output">
              <span role="status">正在生成总结…</span>
              <div className="answer-stream">{partial}</div>
            </div> : null}
          </> : null}
          {!generating && (!summarize || summary !== null) && <>
            <div className="answer-actions">
              <strong>{summarize ? '总结草稿' : draft.excerpt ? '选中片段' : '回答原文'}</strong>
              <div className="seg seg-small" role="group" aria-label="草稿视图">
                {[true, false].map(value => (
                  <button type="button" key={String(value)} aria-pressed={value === preview}
                    onClick={() => setPreview(value)}>{value ? '预览' : 'Markdown 源码'}</button>
                ))}
              </div>
            </div>
            {preview ? <DraftPreview markdown={markdown} /> : (
              <textarea className="answer-editor" aria-label={summarize ? '总结草稿' : '整理草稿'}
                value={summarize ? summary ?? '' : draft.content}
                disabled={busy}
                placeholder="删减、改写或补充自己的理解"
                onChange={event => summarize
                  ? setSummary(event.target.value)
                  : updateDraft({ content: event.target.value })} />
            )}
            {summarize && <textarea aria-label="我的理解" rows={2} value={reflection}
              disabled={busy} onChange={e => setReflection(e.target.value)}
              placeholder="补充自己的理解（可选）" />}
          </>}
          {summarize && error ? <p className="msg-error" role="alert">{error}</p> : null}

          <div className="note-draft-row">
            <label htmlFor="draft-target">目标笔记</label>
            <CaptureTarget choice={choice} busy={busy} courseId={courseId} id="draft-target" />

            <label htmlFor="draft-placement">落点</label>
            <Select
              id="draft-placement"
              disabled={busy || !target}
              value={draft.placement.kind === 'append' ? 'append' : 'position'}
              onChange={(event) => updateDraft({
                placement: event.target.value === 'append' ? { kind: 'append' } : placementAtPosition
              })}
            >
              <option value="position" disabled={placementAtPosition.kind === 'append'}>当前写作位置之后</option>
              <option value="append">文末</option>
            </Select>
          </div>

          {!target && <p className="hint" role="status">请先新建或选择一篇笔记。</p>}
          <SourceChoices candidates={draft.sourceCandidates} titles={resourceTitles}
            onChange={sourceCandidates => updateDraft({ sourceCandidates })} disabled={busy} />

          {!summarize && error ? <p className="msg-error" role="alert">{error}</p> : null}
        </div>

        <div className="note-draft-foot">
          <button type="button" className="btn" disabled={busy} onClick={closeDraft}>
            取消
          </button>
          <button type="button" className="btn btn-primary" aria-busy={busy} disabled={busy || generating || !markdown || !target} onClick={() => void insertDraft()}>
            {busy ? '插入中…' : '确认插入'}
          </button>
        </div>
      </section>
    </div>
  )
}

function DraftPreviewCard ({ spec }: { spec: Exclude<IntelligentUiBlock, { type: 'prompt-form' }> }) {
  const [progress, setProgress] = useState<CardProgress | undefined>(undefined)
  return <IntelligentUiWidget spec={spec} mode="note" progress={progress} onProgress={setProgress} />
}

// Render exactly the Markdown the command will commit. Link ids are pending
// until confirmation, so preview links are intentionally inert.
function DraftPreview ({ markdown }: { markdown: string }) {
  const root = useRef<HTMLDivElement>(null)
  const blocks = useMemo(() => renderNoteMarkdown(markdown).blocks, [markdown])
  useEffect(() => {
    const content = root.current
    if (!content) return
    for (const link of content.querySelectorAll('a')) {
      link.removeAttribute('href')
      link.setAttribute('aria-disabled', 'true')
    }
    for (const image of content.querySelectorAll<HTMLImageElement>('img[data-local-src]')) {
      void resolveNoteImageUrl(image.dataset.localSrc!).then(url => {
        if (!content.contains(image)) return
        if (url) image.src = url
        else image.replaceWith(document.createTextNode(image.alt + '（图片缺失）'))
      })
    }
  }, [blocks])
  return (
    <div
      ref={root}
      aria-label="插入预览"
      tabIndex={0}
      className="answer-output note-preview note-reader"
      onClick={(event) => {
        if ((event.target as Element).closest('a')) event.preventDefault()
      }}
    >
      {blocks.length === 0 ? (
        <p className="hint">草稿为空</p>
      ) : blocks.map((block) => (
        block.uiSpec
          ? <DraftPreviewCard key={block.from} spec={block.uiSpec} />
          : <div key={block.from} dangerouslySetInnerHTML={{ __html: block.html }} />
      ))}
    </div>
  )
}

function SourceChoices ({ candidates, titles, onChange, disabled }: {
  candidates: CaptureDraft['sourceCandidates']
  titles: Record<string, string | undefined>
  onChange: (sources: CaptureDraft['sourceCandidates']) => void
  disabled: boolean
}) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  if (candidates.length === 0) return null

  const selectedCount = candidates.filter(item => item.selected).length
  const allSelected = selectedCount === candidates.length
  const setAll = (selected: boolean) => onChange(candidates.map(item => ({ ...item, selected })))

  const checkbox = (indices: number[], label: string) => {
    const count = indices.filter(i => candidates[i].selected).length
    return (
      <label className="note-draft-source">
        <input type="checkbox" disabled={disabled} checked={count === indices.length}
          ref={el => { if (el) el.indeterminate = count > 0 && count < indices.length }}
          onChange={event => onChange(candidates.map((item, i) =>
            indices.includes(i) ? { ...item, selected: event.target.checked } : item
          ))} />
        <span>{label}</span>
      </label>
    )
  }
  return (
    <div className="note-draft-sources" role="group" aria-label="来源">
      <div className="draft-sources-head">
        <label className="note-draft-source draft-sources-master">
          <input
            type="checkbox"
            disabled={disabled}
            checked={allSelected}
            ref={el => { if (el) el.indeterminate = selectedCount > 0 && !allSelected }}
            onChange={event => setAll(event.target.checked)}
          />
          <span>{selectedCount > 0 ? '来源' : '来源（不插入）'}</span>
        </label>
        <button
          type="button"
          className="draft-sources-toggle"
          disabled={disabled}
          onClick={() => setAll(selectedCount === 0)}
        >
          {selectedCount > 0 ? '不插入来源' : '全选来源'}
        </button>
      </div>
      {sourceGroups(candidates).map(indices => {
        const first = indices[0]
        const { resourceId, selector } = candidates[first]
        const title = titles[resourceId] || '资料'
        if (selector.type !== 'document-text') {
          const label = selector.type === 'message' ? 'AI 回答' : selector.type === 'document-region'
            ? '框选 · ' + title + ' · 第 ' + selector.page + ' 页' +
              (candidates[first].regionImageId ? '' : '（截图不可用）') : title
          return <div key={first}>{checkbox(indices, label)}</div>
        }
        const open = expanded.has(first)
        const label = title + ' · 第 ' + selector.page + ' 页'
        return (
          <div className="draft-group" key={first}>
            <div className="draft-group-head">
              {checkbox(indices, label)}
              <button type="button" aria-expanded={open} aria-label={(open ? '收起' : '展开') + label + '的引用'}
                onClick={() => {
                  const next = new Set(expanded)
                  if (open) next.delete(first)
                  else next.add(first)
                  setExpanded(next)
                }}>
                已选 {indices.filter(i => candidates[i].selected).length}/{indices.length} {open ? '▴' : '▾'}
              </button>
            </div>
            {open && <div className="draft-fragments">{indices.map(i => {
              const { selector: source, citationNumber } = candidates[i]
              return source.type === 'document-text' &&
                <div key={i}>{checkbox([i], (citationNumber ? '〔' + citationNumber + '〕' : '') + source.quote.exact)}</div>
            })}</div>}
          </div>
        )
      })}
    </div>
  )
}
