import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import katex from 'katex'
import { evaluateExperiment, experimentValues, displayValue, type Series } from '../../lib/experiment'
import type { LearningCard } from '../../lib/learningCards'
import { RichBlock, RichInline, type RenderContext } from './CardContent'
import type { Interaction } from './LearningWidget'

type Props<T extends LearningCard['type']> = { spec: Extract<LearningCard, { type: T }>; ctx: RenderContext }

// Match whole TeX atoms, including their indices, without changing command names.
function MathLine ({ latex, symbol, inline = false }: { latex: string; symbol?: string; inline?: boolean }) {
  const html = useMemo(() => {
    const render = (text: string) => katex.renderToString(text, {
      displayMode: !inline, strict: false, trust: false, maxSize: 10, maxExpand: 250
    })
    const atoms = /\\(?:text|mathrm|operatorname)\s*\{[^{}]*\}|(?:\\[a-zA-Z]+|[a-zA-Z])(?:_\s*(?:\{[^{}]*\}|\\[a-zA-Z]+|[a-zA-Z0-9]))?/g
    const highlighted = symbol && latex.replace(/^[a-zA-Z]{2,}$/.test(symbol) ? /\\[a-zA-Z]+|[a-zA-Z]+/g : atoms,
      token => token.replace(/_\{(\w)\}/, '_$1') === symbol.replace(/_\{(\w)\}/, '_$1')
        ? '{\\colorbox{#d2e6cc}{$' + token + '$}}' : token)
    try {
      return render(highlighted || latex)
    } catch {
      try { return render(latex) } catch { return null }
    }
  }, [latex, symbol, inline])
  return html ? <span className="learn-math" data-latex={latex} dangerouslySetInnerHTML={{ __html: html }} /> : <code>{latex}</code>
}

export function Formula ({ spec, ctx }: Props<'formula'>) {
  const [selected, setSelected] = useState(0)
  if (ctx.mode === 'print') {
    return <>
      <MathLine latex={spec.latex} />
      <div className="learn-print-symbols">
        {spec.symbols.map((part, i) => (
          <div key={i} className="learn-reveal learn-print-symbol">
            <div className="learn-print-symbol-head">
              <MathLine latex={part.symbol} inline />
              <strong>{part.name}</strong>
            </div>
            <RichBlock text={part.meaning} ctx={ctx} />
            {part.unit && <div>单位　<RichInline text={part.unit} ctx={ctx} /></div>}
            {part.range && <div>范围　<RichInline text={part.range} ctx={ctx} /></div>}
            {part.intuition && <div className="learn-impact"><RichInline text={part.intuition} ctx={ctx} /></div>}
          </div>
        ))}
      </div>
      {spec.boundary && (
        <div className="learn-print-boundary">
          <strong>适用条件</strong>
          <RichBlock text={spec.boundary} ctx={ctx} />
        </div>
      )}
      {spec.source && <RichInline text={spec.source} ctx={ctx} />}
    </>
  }
  const part = spec.symbols[selected] ?? spec.symbols[0]
  return <>
    <MathLine latex={spec.latex} symbol={part.symbol} />
    <div className="learn-symbols">{spec.symbols.map((v, i) =>
      <button key={i} aria-label={v.name} aria-pressed={i === selected} onClick={() => setSelected(i)}>
        <MathLine latex={v.symbol} inline />
      </button>)}</div>
    <div aria-live="polite" key={selected} className="learn-reveal">
      <strong>{part.name}</strong>
      <RichBlock text={part.meaning} ctx={ctx} />
      {part.unit && <div>单位　<RichInline text={part.unit} ctx={ctx} /></div>}
      {part.range && <div>范围　<RichInline text={part.range} ctx={ctx} /></div>}
      {part.intuition && <div className="learn-impact"><RichInline text={part.intuition} ctx={ctx} /></div>}
    </div>
    {spec.boundary && <details><summary>适用条件</summary><RichBlock text={spec.boundary} ctx={ctx} /></details>}
    {spec.source && <RichInline text={spec.source} ctx={ctx} />}
  </>
}

type PlotData = { labels: string[]; series: Series[]; unit?: string; axis?: string }
const colors = ['var(--brand-primary)', '#b0763e', '#517daa', '#935880', '#47888b']

function Plot ({ data, kind }: { data: PlotData; kind: 'bar' | 'line' }) {
  const { labels, series, unit = '', axis } = data
  const [hidden, setHidden] = useState<number[]>([])
  const [focus, setFocus] = useState(Math.floor(labels.length / 2))
  const visible = series.map((s, i) => ({ ...s, color: colors[i], id: i })).filter(s => !hidden.includes(s.id))
  const points = visible.flatMap(s => s.values).filter(n => n != null)
  const percentage = unit === '%' && points.every(n => n >= 0 && n <= 100)
  const top = percentage ? 100 : Math.max(...points, 0) || (Math.min(...points) < 0 ? 0 : 1)
  const low = Math.min(...points, 0)
  const y = (v: number) => 14 + 140 * (top - v) / (top - low)
  const area = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(336)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(220, Math.round(entry.contentRect.width))))
    observer.observe(area.current!)
    return () => observer.disconnect()
  }, [])
  const band = (width - 90) / labels.length
  const x = (i: number) => 58 + band * (i + 0.5)
  const bar = band * 0.74 / visible.length
  const current = Math.min(focus, labels.length - 1)
  const report = (axis ? axis + ' ' : '') + labels[current] + '　' + visible.map(s =>
    s.label + ' ' + displayValue(s.values[current]) + (s.values[current] == null ? '' : unit)).join('　')
  const ticks = labels.every(l => l.length * 12 + 8 < band)
    ? labels.map((_, i) => i) : Array.from(new Set([0, Math.floor(labels.length / 2), labels.length - 1]))
  return <div className="learn-plot" ref={area}>
    {series.length > 1 && <div className="learn-legend">{series.map((s, i) =>
      <button key={i} aria-pressed={!hidden.includes(i)} disabled={visible.length === 1 && visible[0].id === i}
        onClick={() => setHidden(hidden.includes(i) ? hidden.filter(n => n !== i) : [...hidden, i])}>
        <i style={{ background: colors[i] }} />{s.label}
      </button>)}</div>}
    {points.length ? <>
      <svg viewBox={'0 0 ' + width + ' 184'} role="slider" tabIndex={0} aria-label={axis || '查看数据'} aria-valuemin={1}
        aria-valuemax={labels.length} aria-valuenow={current+1} aria-valuetext={report}
        onKeyDown={e => {
          if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return
          e.preventDefault()
          setFocus(e.key === 'Home' ? 0 : e.key === 'End' ? labels.length - 1 :
            Math.min(labels.length - 1, Math.max(0, current + (e.key === 'ArrowRight' ? 1 : -1))))
        }}
        onPointerMove={e => {
          const rect = e.currentTarget.getBoundingClientRect()
          setFocus(Math.min(labels.length - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width * width - 58) / band))))
        }}>
        {Array.from({ length: 5 }, (_, i) => top - i * (top - low) / 4).map((v, i) =>
          <g key={i}><line x1="58" x2={width-32} y1={y(v)} y2={y(v)} stroke="var(--border-default)" />
            <text x="51" y={y(v) + 4} textAnchor="end">{String(+v.toPrecision(3)).length > 7 ? v.toExponential(1) : String(+v.toPrecision(3))}{percentage && '%'}</text></g>)}
        <line x1="58" x2={width-32} y1={y(0)} y2={y(0)} stroke="var(--text-tertiary)" />
        {ticks.map(i => <text key={i} x={x(i)} y="175" textAnchor="middle">
          {labels[i].length > 5 ? labels[i].slice(0, 4) + '…' : labels[i]}</text>)}
        {kind === 'line' && <line x1={x(current)} x2={x(current)} y1="12" y2="155" stroke="var(--text-tertiary)" strokeDasharray="3 4" />}
        {visible.map((s, j) => <g key={s.id} fill={s.color}>
          {kind === 'line' && <path d={s.values.map((v, i) => v == null ? '' :
            (s.values[i-1] == null ? 'M' : 'L') + x(i) + ' ' + y(v)).join(' ')}
            stroke={s.color} fill="none" strokeWidth="2.4" strokeLinejoin="round" />}
          {s.values.map((v, i) => v == null ? null : kind === 'bar'
            ? <rect key={i} x={x(i) + (j-visible.length/2)*bar} y={Math.min(y(0),y(v))}
                width={bar*0.93} height={Math.abs(y(0)-y(v))} rx={Math.min(bar/5,3)} opacity={i === current ? 1 : 0.76} />
            : (i === current || labels.length <= 18 || (s.values[i-1] == null && s.values[i+1] == null)) &&
              <circle key={i} cx={x(i)} cy={y(v)} r={i === current ? 4.8 : 3} stroke="white" />)}
        </g>)}
      </svg>
      <div className="learn-reading">{report}</div>
    </> : <div role="status">当前范围内没有可绘制的数值，请调整参数。</div>}
  </div>
}

export function Chart ({ spec, ctx }: Props<'chart'>) {
  const [mode, setMode] = useState<'bar' | 'line' | 'table'>(spec.kind)
  const isPrint = ctx.mode === 'print'
  return <>
    {!isPrint && (
      <div className="iui-seg">{(['bar','line','table'] as const).map((key, i) =>
        <button key={key} aria-pressed={key === mode} className={'iui-seg-btn' + (mode === key ? ' is-active' : '')}
          onClick={() => setMode(key)}>{['柱状图','折线图','数据表'][i]}</button>)}</div>
    )}
    {mode === 'table' ? <div className="md-table-wrap"><table>
      <thead><tr><th>{spec.axis || '项目'}</th>{spec.series.map((s,i) =>
        <th key={i}>{s.label}{spec.unit && ' (' + spec.unit + ')'}</th>)}</tr></thead>
      <tbody>{spec.labels.map((label, i) => <tr key={i}>
        <th>{label}</th>{spec.series.map((s,j) => <td key={j}>{s.values[i] ?? '—'}</td>)}
      </tr>)}</tbody>
    </table></div> : <Plot kind={mode} data={spec} />}
    {(spec.source || spec.origin === '示例数据') && <small>
      {spec.origin === '示例数据' && spec.origin}
      {spec.source && <RichInline text={spec.source} ctx={ctx} />}
    </small>}
  </>
}

export function Simulator ({ spec, ctx, progress, onProgress }: Props<'simulator'> & Interaction) {
  const [drag, setDrag] = useState<number[] | null>(null)
  const values = drag ?? experimentValues(spec, progress?.values)
  const data = evaluateExperiment(spec, values)
  const isPrint = ctx.mode === 'print'
  const commit = (next: number[]) => {
    setDrag(null)
    onProgress({ values: next })
  }
  return <>
    {spec.latex ? <MathLine latex={spec.latex} /> : <div className="learn-equation">{data.equation}</div>}
    <Plot data={data} kind={spec.mode === 'softmax' ? 'bar' : 'line'} />
    {isPrint ? (
      <div className="learn-print-params">
        {spec.parameters.map((p, i) => (
          <span key={p.id} className="learn-print-param">{p.label}：{values[i]}</span>
        ))}
      </div>
    ) : (
      <>
        {spec.parameters.map((p, i) => {
          const update = (v: number) => values.map((n,j) => j === i ? v : n)
          return <div className="learn-param" key={p.id}>
            <span>{p.label}</span>
            <input type="number" aria-label={p.label + '数值'} min={p.min} max={p.max} step={p.step}
              key={values[i]} defaultValue={values[i]} onBlur={e => {
                const el = e.currentTarget
                if (el.value !== '' && el.validity.valid) commit(update(el.valueAsNumber))
                else el.value = String(values[i])
              }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
            <input type="range" aria-label={p.label} min={p.min} max={p.max} step={p.step} value={values[i]}
              onChange={e => setDrag(update(e.currentTarget.valueAsNumber))}
              onPointerUp={e => commit(update(e.currentTarget.valueAsNumber))}
              onKeyUp={e => commit(update(e.currentTarget.valueAsNumber))}
              onBlur={() => { if (drag) commit(drag) }} onPointerCancel={() => setDrag(null)} />
            <small>{p.min}</small><small>{p.max}</small>
          </div>
        })}
        <div className="learn-actions">
          {spec.presets?.map((preset,i) => <button key={i} onClick={() => commit(preset.values)}>{preset.label}</button>)}
          <button onClick={() => commit(experimentValues(spec))}>重置</button>
        </div>
      </>
    )}
    {spec.source && <RichInline text={spec.source} ctx={ctx} />}
  </>
}
