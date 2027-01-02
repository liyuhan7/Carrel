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
import { CaptureCardButton, RichBlock, RichInline, type RenderContext } from './CardContent'
import { LearningWidget, type Interaction } from './LearningWidget'
import { IconDisclosure } from '../Icons'

type CitationIndex = ReturnType<typeof citationIndex>

function CalloutWidget ({ spec, ctx }: { spec: CalloutBlock; ctx: RenderContext }) {
  return (
    <section className={`iui-card iui-callout is-${spec.variant}`} aria-label={spec.title}>
      <div className="iui-callout-head">
        <span className="iui-badge">{CALLOUT_VARIANT_LABEL[spec.variant]}</span>
        <strong className="iui-title"><RichInline text={spec.title} ctx={ctx} /></strong>
        <CaptureCardButton spec={spec} onCapture={ctx.onCaptureCard} />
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
  const [focusedSubject, setFocusedSubject] = useState<number | null>(null)

  return (
    <section className="iui-card iui-comparison" aria-label={spec.title || '概念对比'}>
      <div className="iui-head">
        <strong className="iui-title">{spec.title || '概念对比'}</strong>
        <CaptureCardButton spec={spec} onCapture={ctx.onCaptureCard} />
      </div>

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
            {spec.rows.map((row, rIdx) => (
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

      {spec.takeaway ? (
        <div className="iui-takeaway">
          <RichInline text={spec.takeaway} ctx={ctx} />
        </div>
      ) : null}
    </section>
  )
}

function StepsWidget ({ spec, ctx }: { spec: StepsBlock; ctx: RenderContext }) {
  const isPrint = ctx.mode === 'print'
  const initialExpanded = () => {
    if (isPrint || spec.defaultExpanded === 'all' || spec.steps.length <= 2) {
      return new Set(spec.steps.map((_, idx) => idx))
    }
    return new Set([0])
  }
  const [expanded, setExpanded] = useState<Set<number>>(initialExpanded)
  const allOpen = isPrint || expanded.size === spec.steps.length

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
          {!isPrint ? (
            <button type="button" className="iui-chip-btn" onClick={toggleAll}>
              {allOpen ? '仅看首步' : '全部展开'}
            </button>
          ) : null}
          <CaptureCardButton spec={spec} onCapture={ctx.onCaptureCard} />
        </div>
      </div>
      <ol className="iui-step-list">
        {spec.steps.map((step, index) => {
          const isOpen = isPrint || expanded.has(index)
          const hasNext = !isPrint && index + 1 < spec.steps.length && !expanded.has(index + 1)
          return (
            <li key={index} className={`iui-step-item${isOpen ? ' is-open' : ''}`}>
              <button
                type="button"
                className="iui-step-trigger"
                aria-expanded={isOpen}
                onClick={() => !isPrint && toggleStep(index)}
              >
                <span className="iui-step-num" aria-hidden="true">{index + 1}</span>
                <span className="iui-step-heading">
                  <span className="iui-step-title"><RichInline text={step.title} ctx={ctx} /></span>
                  {step.summary && !isOpen ? (
                    <span className="iui-step-summary"><RichInline text={step.summary} ctx={ctx} /></span>
                  ) : null}
                </span>
                {!isPrint ? <IconDisclosure size={13} expanded={isOpen} className="iui-step-caret" /> : null}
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

  if (ctx.mode === 'print') {
    return (
      <section className="iui-card iui-tabs iui-print-tabs" aria-label={spec.title || '多视角解析'}>
        {spec.title ? (
          <div className="iui-head">
            <strong className="iui-title">{spec.title}</strong>
          </div>
        ) : null}
        <div className="iui-print-tab-list">
          {spec.tabs.map((tab, idx) => (
            <div key={idx} className="iui-print-tab-item">
              <div className="iui-print-tab-label">{tab.label}</div>
              <div className="iui-tab-panel">
                <RichBlock text={tab.content} ctx={ctx} />
              </div>
            </div>
          ))}
        </div>
      </section>
    )
  }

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
      {spec.title || ctx.onCaptureCard ? (
        <div className="iui-head">
          <strong className="iui-title">{spec.title || '多视角解析'}</strong>
          <CaptureCardButton spec={spec} onCapture={ctx.onCaptureCard} />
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

const EMPTY_CITATIONS: Citation[] = []
const EMPTY_REGISTRY: DocManifestEntry[] = []

export function IntelligentUiWidget ({
  spec,
  mode = 'chat',
  citations = EMPTY_CITATIONS,
  docRegistry = EMPTY_REGISTRY,
  index,
  noteEnv,
  onCaptureCard,
  ...interaction
}: Interaction & {
  spec: IntelligentUiBlock
  mode?: 'chat' | 'note' | 'print'
  citations?: Citation[]
  docRegistry?: DocManifestEntry[]
  index?: CitationIndex
  noteEnv?: Record<string, unknown>
  onCaptureCard?: (fence: string) => void
}) {
  const ctx: RenderContext = { mode, citations, docRegistry, index, noteEnv, onCaptureCard }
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
