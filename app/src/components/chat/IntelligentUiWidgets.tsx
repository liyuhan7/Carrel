import { useState, type KeyboardEvent } from 'react'
import type { Citation, DocManifestEntry } from '../../types'
import type { citationIndex } from '../../lib/citations'
import {
  CALLOUT_VARIANT_LABEL,
  PENDING_UI_LABEL,
  type CalloutBlock,
  type ComparisonBlock,
  type IntelligentUiBlock,
  type IntelligentUiType,
  type StepsBlock,
  type TabsBlock
} from '../../lib/intelligentUi'
import { RichBlock, RichInline, CaptureCardButton, type RenderContext } from './CardContent'
import { LearningWidget, type Interaction } from './LearningWidget'
import { IconDisclosure } from '../Icons'

type CitationIndex = ReturnType<typeof citationIndex>

function CalloutWidget ({ spec, ctx }: { spec: CalloutBlock; ctx: RenderContext }) {
  return (
    <section className={`iui-card iui-callout is-${spec.variant}`} aria-label={spec.title}>
      <div className="iui-callout-head">
        <span className="iui-badge">{CALLOUT_VARIANT_LABEL[spec.variant]}</span>
        <strong className="iui-title"><RichInline text={spec.title} ctx={ctx} /></strong>
        <CaptureCardButton spec={spec} onCapture={ctx.onCaptureMarkdown} />
      </div>
      {spec.body ? <RichBlock text={spec.body} ctx={ctx} /> : null}
      {spec.bullets?.length ? (
        <ul className="iui-bullets">
          {spec.bullets.map((item, idx) => (
            <li key={idx}><RichInline text={item} ctx={ctx} /></li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}

function ComparisonWidget ({ spec, ctx }: { spec: ComparisonBlock; ctx: RenderContext }) {
  const [mode, setMode] = useState<'table' | 'cards'>(spec.subjects.length >= 4 ? 'cards' : 'table')
  const [onlyDiff, setOnlyDiff] = useState(false)
  const [focusedSubject, setFocusedSubject] = useState<number | null>(null)

  const highlightedCount = spec.rows.filter((row) => row.highlight).length
  const canFilterDiff = highlightedCount > 0 && highlightedCount < spec.rows.length
  const visibleRows = onlyDiff && canFilterDiff ? spec.rows.filter((row) => row.highlight) : spec.rows

  return (
    <section className="iui-card iui-comparison" aria-label={spec.title || '概念对比'}>
      <div className="iui-head">
        <strong className="iui-title">{spec.title || '概念对比'}</strong>
        <div className="iui-controls">
          {canFilterDiff ? (
            <button
              type="button"
              className={`iui-chip-btn${onlyDiff ? ' is-active' : ''}`}
              aria-pressed={onlyDiff}
              onClick={() => setOnlyDiff((v) => !v)}
            >
              仅看差异
            </button>
          ) : null}
          <div className="iui-seg" role="group" aria-label="切换视图">
            <button
              type="button"
              className={`iui-seg-btn${mode === 'table' ? ' is-active' : ''}`}
              aria-pressed={mode === 'table'}
              onClick={() => setMode('table')}
            >
              表格
            </button>
            <button
              type="button"
              className={`iui-seg-btn${mode === 'cards' ? ' is-active' : ''}`}
              aria-pressed={mode === 'cards'}
              onClick={() => setMode('cards')}
            >
              卡片
            </button>
          </div>
          <CaptureCardButton spec={spec} onCapture={ctx.onCaptureMarkdown} />
        </div>
      </div>

      {mode === 'table' ? (
        <div className="md-table-wrap iui-table-wrap">
          <table className="iui-table">
            <thead>
              <tr>
                <th scope="col">维度</th>
                {spec.subjects.map((subject, idx) => (
                  <th
                    key={idx}
                    scope="col"
                    className={focusedSubject === idx ? 'is-focused' : undefined}
                  >
                    <button
                      type="button"
                      className="iui-col-focus"
                      aria-pressed={focusedSubject === idx}
                      onClick={() => setFocusedSubject((cur) => (cur === idx ? null : idx))}
                    >
                      <RichInline text={subject} ctx={ctx} />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, rIdx) => (
                <tr key={rIdx} className={row.highlight ? 'is-highlight' : undefined}>
                  <th scope="row">
                    <RichInline text={row.dimension} ctx={ctx} />
                  </th>
                  {row.values.map((val, cIdx) => (
                    <td
                      key={cIdx}
                      className={focusedSubject === cIdx ? 'is-focused' : focusedSubject !== null ? 'is-dimmed' : undefined}
                    >
                      <RichInline text={val} ctx={ctx} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="iui-compare-cards">
          {visibleRows.map((row, rIdx) => (
            <div key={rIdx} className={`iui-compare-row-card${row.highlight ? ' is-highlight' : ''}`}>
              <div className="iui-compare-dim">
                <RichInline text={row.dimension} ctx={ctx} />
              </div>
              <dl className="iui-compare-dl">
                {spec.subjects.map((subject, cIdx) => (
                  <div key={cIdx} className="iui-compare-pair">
                    <dt><RichInline text={subject} ctx={ctx} /></dt>
                    <dd><RichInline text={row.values[cIdx] ?? '—'} ctx={ctx} /></dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}

      {spec.takeaway ? (
        <div className="iui-takeaway">
          <RichInline text={spec.takeaway} ctx={ctx} />
        </div>
      ) : null}
    </section>
  )
}

function StepsWidget ({ spec, ctx }: { spec: StepsBlock; ctx: RenderContext }) {
  const initialExpanded = () => {
    if (spec.defaultExpanded === 'all' || spec.steps.length <= 2) {
      return new Set(spec.steps.map((_, idx) => idx))
    }
    return new Set([0])
  }
  const [expanded, setExpanded] = useState<Set<number>>(initialExpanded)
  const allOpen = expanded.size === spec.steps.length

  const toggleStep = (index: number) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const toggleAll = () => {
    setExpanded(allOpen ? new Set([0]) : new Set(spec.steps.map((_, idx) => idx)))
  }

  const openNext = (currentIndex: number) => {
    const nextIndex = currentIndex + 1
    if (nextIndex >= spec.steps.length) return
    setExpanded((prev) => {
      const next = new Set(prev)
      next.add(nextIndex)
      return next
    })
  }

  return (
    <section className="iui-card iui-steps" aria-label={spec.title || '分步推导'}>
      <div className="iui-head">
        <strong className="iui-title">{spec.title || '分步推导'}</strong>
        <div className="iui-controls">
          <span className="iui-count">{spec.steps.length} 步</span>
          <button type="button" className="iui-chip-btn" onClick={toggleAll}>
            {allOpen ? '仅看首步' : '全部展开'}
          </button>
          <CaptureCardButton spec={spec} onCapture={ctx.onCaptureMarkdown} />
        </div>
      </div>
      <ol className="iui-step-list">
        {spec.steps.map((step, index) => {
          const isOpen = expanded.has(index)
          const hasNext = index + 1 < spec.steps.length && !expanded.has(index + 1)
          return (
            <li key={index} className={`iui-step-item${isOpen ? ' is-open' : ''}`}>
              <button
                type="button"
                className="iui-step-trigger"
                aria-expanded={isOpen}
                onClick={() => toggleStep(index)}
              >
                <span className="iui-step-num" aria-hidden="true">{index + 1}</span>
                <span className="iui-step-heading">
                  <span className="iui-step-title"><RichInline text={step.title} ctx={ctx} /></span>
                  {step.summary && !isOpen ? (
                    <span className="iui-step-summary"><RichInline text={step.summary} ctx={ctx} /></span>
                  ) : null}
                </span>
                <IconDisclosure size={13} expanded={isOpen} className="iui-step-caret" />
              </button>
              {isOpen ? (
                <div className="iui-step-body">
                  {step.summary ? (
                    <p className="iui-step-lead"><RichInline text={step.summary} ctx={ctx} /></p>
                  ) : null}
                  <RichBlock text={step.detail} ctx={ctx} />
                  {hasNext ? (
                    <button type="button" className="iui-next-step" onClick={() => openNext(index)}>
                      展开第 {index + 2} 步
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function TabsWidget ({ spec, ctx }: { spec: TabsBlock; ctx: RenderContext }) {
  const [active, setActive] = useState(0)
  const safeActive = Math.min(active, spec.tabs.length - 1)
  const current = spec.tabs[safeActive]

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      setActive((idx + 1) % spec.tabs.length)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setActive((idx - 1 + spec.tabs.length) % spec.tabs.length)
    }
  }

  return (
    <section className="iui-card iui-tabs" aria-label={spec.title || '多视角解析'}>
      {spec.title || ctx.onCaptureMarkdown ? (
        <div className="iui-head">
          <strong className="iui-title">{spec.title || '多视角解析'}</strong>
          <div className="iui-controls">
            <CaptureCardButton spec={spec} onCapture={ctx.onCaptureMarkdown} />
          </div>
        </div>
      ) : null}
      <div className="iui-tab-bar" role="tablist" aria-label={spec.title || '切换视角'}>
        {spec.tabs.map((tab, idx) => (
          <button
            key={idx}
            type="button"
            role="tab"
            aria-selected={idx === safeActive}
            tabIndex={idx === safeActive ? 0 : -1}
            className={`iui-tab-btn${idx === safeActive ? ' is-active' : ''}`}
            onClick={() => setActive(idx)}
            onKeyDown={(event) => onTabKeyDown(event, idx)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="iui-tab-panel" role="tabpanel">
        <RichBlock text={current.content} ctx={ctx} />
      </div>
    </section>
  )
}

export function PendingUiCard ({ uiType }: { uiType: IntelligentUiType | null }) {
  const label = uiType ? PENDING_UI_LABEL[uiType] : '正在整理结构化卡片…'
  return (
    <div className="iui-card iui-pending" role="status" aria-live="polite">
      <div className="iui-pending-head">
        <span className="iui-pending-dot" aria-hidden="true" />
        <span>{label}</span>
      </div>
      <div className="iui-pending-bars" aria-hidden="true">
        <span className="iui-pending-bar is-wide" />
        <span className="iui-pending-bar is-mid" />
      </div>
    </div>
  )
}

export function IntelligentUiWidget ({
  spec,
  citations,
  docRegistry,
  index,
  onCaptureMarkdown,
  ...interaction
}: Interaction & {
  spec: IntelligentUiBlock
  citations: Citation[]
  docRegistry: DocManifestEntry[]
  index: CitationIndex
  onCaptureMarkdown?: (markdown: string) => void
}) {
  const ctx: RenderContext = { citations, docRegistry, index, onCaptureMarkdown }
  switch (spec.type) {
    case 'callout':
      return <CalloutWidget spec={spec} ctx={ctx} />
    case 'comparison':
      return <ComparisonWidget spec={spec} ctx={ctx} />
    case 'steps':
      return <StepsWidget spec={spec} ctx={ctx} />
    case 'tabs':
      return <TabsWidget spec={spec} ctx={ctx} />
    default:
      return <LearningWidget spec={spec} ctx={ctx} {...interaction} />
  }
}
