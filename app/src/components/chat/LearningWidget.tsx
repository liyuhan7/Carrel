import { IconArrowLeft, IconArrowRight, IconArrowUp, IconChevronRight, IconMinus, IconPlus, IconRefresh } from '../Icons'
import { useState } from 'react'
import type { CardProgress, LearningCard } from '../../lib/learningCards'
import { stripInlineMarkers } from '../../lib/verify'
import { CaptureCardButton, RichBlock, RichInline, type RenderContext } from './CardContent'
import { Chart, Simulator, Formula } from './ScienceCards'
import './learning.css'

export interface Interaction {
  progress?: CardProgress
  onProgress: (progress: CardProgress) => void
  onAsk?: (text: string) => void
}
type Props<T extends LearningCard['type']> = { spec: Extract<LearningCard, { type: T }>; ctx: RenderContext }

function Timeline ({ spec, ctx }: Props<'timeline'>) {
  const [open, setOpen] = useState([0])
  const all = open.length === spec.events.length
  return <>
    <div className="learn-events">
      {spec.events.map((event, i) => {
        const expanded = open.includes(i)
        return <div key={i} className={expanded ? 'event active' : 'event'}>
          <button aria-expanded={expanded} onClick={() => setOpen(expanded ? open.filter(n => n !== i) : [...open, i])}>
            <span>{event.date}</span><strong>{event.title}</strong><span aria-hidden>{expanded ? '−' : '+'}</span>
          </button>
          {expanded && <div className="learn-reveal">
            <RichBlock text={event.detail} ctx={ctx} />
            {event.impact && <div className="learn-impact"><RichInline text={event.impact} ctx={ctx} /></div>}
          </div>}
        </div>
      })}
    </div>
    <button className="learn-link" onClick={() => setOpen(all ? [] : spec.events.map((_, i) => i))}>
      {all ? '全部收起' : '全部展开'}
    </button>
  </>
}

function Tradeoffs ({ spec, ctx }: Props<'pros-cons'>) {
  const [view, setView] = useState(0)
  const labels = ['全部', spec.proLabel || '支持', spec.conLabel || '反对']
  return <>
    <div className="learn-filters">{labels.map((label, i) =>
      <button key={i} className={'iui-seg-btn' + (i === view ? ' is-active' : '')} aria-pressed={view === i}
        onClick={() => setView(i)}>{i === 1 ? <IconPlus /> : i === 2 ? <IconMinus /> : null}{label}</button>)}</div>
    <div className="learn-sides">
      {[spec.pros, spec.cons].map((side, i) => <div className="learn-side" role="group" aria-label={labels[i + 1]} hidden={!!view && view !== i + 1} key={i}>
        {side.map((point, j) => {
          const title = <>{i ? <IconMinus /> : <IconPlus />}<RichInline text={point.title} ctx={ctx} /></>
          return point.detail
            ? <details key={j}><summary>{title}<IconChevronRight /></summary>
                <RichBlock text={point.detail} ctx={ctx} /></details>
            : <div key={j}>{title}</div>
        })}
      </div>)}
    </div>
    {spec.takeaway && <RichBlock text={spec.takeaway} ctx={ctx} />}
  </>
}

function Diagram ({ spec, ctx }: Props<'diagram'>) {
  const [selected, select] = useState(spec.layers[0][0].label)
  const width = Math.max(2, ...spec.layers.map(row => row.length)) * 124
  const height = spec.layers.length * 82 - 26
  const nodes = spec.layers.flatMap((row, i) => row.map((node, j) => ({
    ...node, x: (j + .5) * width / row.length, y: 28 + i * 82
  })))
  const active = nodes.find(n => n.label === selected) ?? nodes[0]
  return <>
    <div className="learn-graph">
      <svg viewBox={`0 0 ${width} ${height}`} style={{ minWidth: width * .85, maxWidth: width * 1.15 }}
        role="group" aria-label={spec.title}>
        {nodes.flatMap(to => to.from.map(label => {
          const from = nodes.find(n => n.label === label)!
          const lit = active === from || active === to
          const mid = from.y + 41
          const endX = to.from.length > 1 ? to.x + (from.x - to.x) * .2 : to.x
          return <path key={JSON.stringify([label, to.label])} className={lit ? 'lit' : undefined}
            d={`M${from.x} ${from.y + 22} C${from.x} ${mid} ${endX} ${mid} ${endX} ${to.y - 24} m-4 -5 l4 5 4 -5`} />
        }))}
        {nodes.map(n => {
          const related = active.from.includes(n.label) || n.from.includes(active.label)
          const chars = Array.from(n.label)
          const split = chars.length > 7 ? Math.ceil(chars.length / 2) : chars.length
          return <g key={n.label} role="button" aria-label={n.label} aria-pressed={active === n} tabIndex={0}
            className={related ? 'related' : undefined} transform={`translate(${n.x} ${n.y})`}
            onClick={() => select(n.label)} onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(n.label) }
            }}>
            <rect x="-56" y="-22" width="112" height="44" rx="9" />
            <text y={chars.length > split ? -4 : 5}>{chars.slice(0, split).join('')}</text>
            {chars.length > split && <text y="13">{chars.slice(split).join('')}</text>}
          </g>
        })}
      </svg>
    </div>
    <div key={active.label} className="learn-feedback learn-reveal" role="status">
      <strong>{active.label}</strong>
      <RichBlock text={[active.detail, active.source].filter(Boolean).join(' ')} ctx={ctx} />
    </div>
  </>
}

function PromptForm ({ spec, ctx, progress, onProgress, onAsk }: Props<'prompt-form'> & Interaction) {
  const choice = progress?.choice
  const option = choice == null ? undefined : spec.options[choice]
  const question = option?.question
  return <>
    <div className="learn-symbols">{spec.options.map((o, i) =>
      <button key={o.label} aria-pressed={choice === i} onClick={() => onProgress({ choice: i })}>{o.label}</button>)}</div>
    {option?.result && <div key={choice} className="learn-reveal" role="status">
      <RichBlock text={option.result} ctx={ctx} />
    </div>}
    {question && <div className="learn-followup">
      <span>{question}</span>
      <button title="发送追问" aria-label={'发送追问：' + question} disabled={!onAsk}
        onClick={() => onAsk?.(question)}><IconArrowUp /></button>
    </div>}
  </>
}

function Meter ({ total, count, label }: { total: number; count: number; label: string }) {
  return <div className="learn-meter">
    <progress value={count} max={total} aria-label={label} />
    <span aria-live="polite" title={label}>{count} / {total}</span>
  </div>
}

function Checklist ({ spec, ctx, progress, onProgress }: Props<'checklist'> & Interaction) {
  const [pending, setPending] = useState(false)
  const checked = progress?.checked ?? []
  return <>
    <Meter label="已完成" count={checked.length} total={spec.items.length} />
    <div>{spec.items.map((item, i) => {
      const done = checked.includes(i)
      return <div key={i} hidden={pending && done} className="learn-task">
        <input type="checkbox" aria-label={stripInlineMarkers(item.title)} checked={done}
          onChange={() => onProgress({ checked: done ? checked.filter(n => n !== i) : [...checked, i] })} />
        <div><RichInline text={item.title} ctx={ctx} />
          {item.detail && <RichBlock text={item.detail} ctx={ctx} />}</div>
      </div>
    })}</div>
    {pending && checked.length === spec.items.length && <span role="status">全部完成</span>}
    <button className="learn-link" aria-pressed={pending} onClick={() => setPending(!pending)}>
      {pending ? '显示全部' : '只看未完成'}
    </button>
  </>
}

function Flashcards ({ spec, ctx, progress, onProgress }: Props<'flashcards'> & Interaction) {
  const [back, setBack] = useState(false)
  const { marks = [], page = 0, review = false } = progress ?? {}
  const total = spec.cards.length
  const known = marks.filter(m => m === 'known').length
  const i = Math.min(page, total)
  const card = spec.cards[i]
  const move = (direction: number, next = marks) => {
    let n = i + direction
    while (review && n >= 0 && n < total && next[n] === 'known') n += direction
    if (n < 0) return
    setBack(false)
    onProgress({ marks: next, page: n, review })
  }
  const mark = (value: 'known' | 'again') => {
    const next = [...marks]
    next[i] = value
    move(1, next)
  }
  return <>
    <Meter label="已掌握" total={total} count={known} />
    {card ? <div className="learn-deck" onKeyDown={e => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        move(e.key === 'ArrowLeft' ? -1 : 1)
      }
    }}>
      <div className="learn-face">
        <button className="learn-flip" title={back ? '查看问题' : '查看答案'} aria-label={back ? '查看问题' : '查看答案'} aria-pressed={back} onClick={() => setBack(!back)} />
        <div key={String(back)} className="learn-side-text">
          <RichBlock text={back ? card.back : card.front} ctx={ctx} />
          <IconRefresh size={16} />
        </div>
      </div>
      <div className="learn-actions">
        <button aria-label="上一张" disabled={!i || (review && !spec.cards.slice(0,i).some((_, n) => marks[n] !== 'known'))} onClick={() => move(-1)}><IconArrowLeft size={16} /></button>
        <span>第 {i+1} 张{marks[i] ? marks[i] === 'known' ? ' · 已掌握' : ' · 再复习' : ''}</span>
        <button aria-label="下一张" onClick={() => move(1)}><IconArrowRight size={16} /></button>
      </div>
      {back && <div className="learn-actions">
        <button onClick={() => mark('again')}>再复习</button>
        <button className="learn-main" onClick={() => mark('known')}>记住了</button>
      </div>}
    </div> : <div className="learn-actions">
      <button onClick={() => onProgress({ marks, page: 0 })}>从头查看</button>
      {known < total && <button className="learn-main" onClick={() => {
        onProgress({ marks, review: true, page: spec.cards.findIndex((_, n) => marks[n] !== 'known') })
      }}>复习剩余 {total - known} 张</button>}
    </div>}
  </>
}

function Quiz ({ spec, ctx, progress, onProgress, onAsk }: Props<'quiz'> & Interaction) {
  const { answers = [], page = 0 } = progress ?? {}
  const i = Math.min(page, spec.questions.length - 1)
  const q = spec.questions[i]
  const choice = answers[i]
  const answered = choice != null
  const correct = choice === q.answer
  const total = spec.questions.length
  const count = spec.questions.filter((_, n) => answers[n] != null).length
  const hits = spec.questions.filter((item, n) => item.answer === answers[n]).length
  return <>
    <Meter label="已答" count={count} total={total} />
    <RichBlock text={q.question} ctx={ctx} />
    <div className="learn-options">{q.options.map((option, n) => {
      const result = answered && n === q.answer ? 'right' : choice === n ? 'wrong' : ''
      return <div key={n} className={'learn-choice ' + result}>
        <button disabled={answered} onClick={() => {
          const next = [...answers]
          next[i] = n
          onProgress({ page: i, answers: next })
        }} aria-label={String.fromCharCode(65+n) + ' ' + stripInlineMarkers(option)} />
        <span aria-hidden>{String.fromCharCode(65+n) + (result === 'right' ? ' ✓' : result === 'wrong' ? ' ×' : '')}</span>
        <div><RichInline text={option} ctx={ctx} /></div>
      </div>
    })}</div>
    {answered && <div className="learn-feedback learn-reveal" role="status">
      <strong>{correct ? '回答正确' : '正确答案是 ' + String.fromCharCode(65 + q.answer)}</strong>
      {q.feedback?.[choice] && <RichBlock text={q.feedback[choice]} ctx={ctx} />}
      <RichBlock text={q.explanation} ctx={ctx} />
      {!correct && <button className="learn-link" disabled={!onAsk}
        onClick={() => onAsk?.(stripInlineMarkers('关于“' + q.question + '”，我选了“' + q.options[choice] +
          '”，正确答案是“' + q.options[q.answer] + '”。请解释我错在哪里。'))}>追问错因</button>}
    </div>}
    <div className="learn-actions">
      {i > 0 && <button onClick={() => onProgress({ answers, page: i-1 })}>上一题</button>}
      {count === total && <span>答对 {hits} / {total}</span>}
      {answered && (i < total - 1
        ? <button className="learn-main" onClick={() => onProgress({ answers, page: i+1 })}>下一题</button>
        : <button onClick={() => onProgress({})}>重新练习</button>)}
    </div>
  </>
}

export function LearningWidget ({ spec, ctx, ...interaction }: { spec: LearningCard; ctx: RenderContext } & Interaction) {
  function body () {
    switch (spec.type) {
      case 'timeline': return <Timeline spec={spec} ctx={ctx} />
      case 'diagram': return <Diagram spec={spec} ctx={ctx} />
      case 'prompt-form': return <PromptForm spec={spec} ctx={ctx} {...interaction} />
      case 'pros-cons': return <Tradeoffs spec={spec} ctx={ctx} />
      case 'checklist': return <Checklist spec={spec} ctx={ctx} {...interaction} />
      case 'flashcards': return <Flashcards spec={spec} ctx={ctx} {...interaction} />
      case 'quiz': return <Quiz spec={spec} ctx={ctx} {...interaction} />
      case 'formula': return <Formula spec={spec} ctx={ctx} />
      case 'chart': return <Chart spec={spec} ctx={ctx} />
      case 'simulator': return <Simulator spec={spec} ctx={ctx} {...interaction} />
    }
  }
  return <section className={'iui-card learn learn-' + spec.type} aria-label={spec.title}>
    <div className="iui-head">
      <strong className="iui-title"><RichInline text={spec.title} ctx={ctx} /></strong>
      <CaptureCardButton spec={spec} progress={interaction.progress} onCapture={ctx.onCaptureMarkdown} />
    </div>
    <div className="learn-content">{body()}</div>
  </section>
}
