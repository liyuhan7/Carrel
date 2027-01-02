import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { algorithmFrames, algorithmNames, type AlgorithmCard, type AlgorithmFrame } from '../../lib/algorithm'
import { IconArrowLeft, IconArrowRight, IconCheck, IconRefresh } from '../Icons'
import { RichInline, type RenderContext } from './CardContent'
import type { Interaction } from './LearningWidget'
import './algorithmWidget.css'

function ArrayView ({ frames, page }: { frames: AlgorithmFrame[]; page: number }) {
  const board = useRef<HTMLDivElement>(null)
  const previous = useRef(page)
  const { items, compared, sorted } = frames[page]
  const values = items.map(item => item.value)
  const low = Math.min(0, ...values)
  const range = Math.max(0, ...values) - low || 1
  const digits = Math.max(...values.map(value => String(value).length))

  // Look up the old slots in the current grid, including when it wraps.
  // Stable item ids distinguish duplicates and make backward steps reversible.
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = page
    if (Math.abs(from - page) !== 1 || !frames[Math.max(from, page)].swapped ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const slots = [...board.current!.children] as HTMLElement[]
    const moves = items.map(({ id }, i) => {
      const j = frames[from].items.findIndex(item => item.id === id)
      if (j === i) return
      const dx = slots[j].offsetLeft - slots[i].offsetLeft
      const dy = slots[j].offsetTop - slots[i].offsetTop
      const lift = j < i ? -14 : 14
      return slots[i].animate([
        { transform: `translate(${dx}px, ${dy}px)` },
        { transform: `translate(${dx/2}px, ${dy/2 + lift}px)` },
        { transform: 'translate(0, 0)' }
      ], { duration: 360, easing: 'ease-in-out' })
    })
    return () => moves.forEach(move => move?.cancel())
  }, [page, items, frames])

  return <div className="algorithm-array" ref={board} role="img" aria-label={'当前数组 ' + values.join('，')}
    style={{ maxWidth: items.length * 68, '--slot': Math.max(24, 8 + digits * 8) + 'px' } as CSSProperties}>
    {items.map(({ value, id }, i) => {
      const active = compared.includes(i)
      const done = sorted.includes(i)
      return <div key={id} className={'algorithm-cell' + (active ? ' is-compared' : '') + (done ? ' is-sorted' : '')}>
        <div className="algorithm-track">
          {low < 0 && <div className="algorithm-zero" style={{ bottom: -low / range * 100 + '%' }} />}
          <div className="algorithm-bar" style={{
            bottom: (Math.min(0, value) - low) / range * 100 + '%',
            height: Math.abs(value) / range * 100 + '%'
          }} />
        </div>
        <span className="algorithm-value">{value}</span>
        {done && <IconCheck size={13} strokeWidth={2} />}
      </div>
    })}
  </div>
}

export function AlgorithmWidget ({ spec, ctx, progress, onProgress }: Interaction & {
  spec: AlgorithmCard
  ctx: RenderContext
}) {
  const frames = useMemo(() => algorithmFrames(spec), [spec])
  const last = frames.length - 1
  // Persist manual steps, pauses and completion, never every playback tick.
  const [playhead, setPlayhead] = useState<number | null>(null)
  const playing = playhead !== null
  const saved = progress?.page ?? 0
  const page = playhead ?? (Number.isInteger(saved) && saved >= 0 && saved <= last ? saved : 0)
  const frame = frames[page]
  const finished = page === last
  const move = (next: number) => {
    setPlayhead(null)
    if (next !== saved) onProgress({ page: next })
  }
  const advance = useEffectEvent(() => {
    if (!playing) return
    if (page + 1 >= last) move(last)
    else setPlayhead(page + 1)
  })
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(advance, 1250)
    return () => window.clearTimeout(timer)
  }, [playing, page])

  const isPrint = ctx.mode === 'print'
  const name = algorithmNames[spec.algorithm]
  const order = spec.order === 'desc' ? '降序' : '升序'

  if (isPrint) {
    const printPage = saved > 0 ? page : last
    const passRows: Array<{ label: string; values: string; description: string }> = [
      {
        label: '初始',
        values: `[${frames[0].items.map((v) => v.value).join(', ')}]`,
        description: frames[0].description
      }
    ]
    let prevPass = 0
    for (let i = 1; i < frames.length; i++) {
      const isLastOfPass = i === last || frames[i + 1].pass !== frames[i].pass
      if (isLastOfPass && frames[i].pass !== prevPass) {
        prevPass = frames[i].pass
        passRows.push({
          label: `第 ${frames[i].pass} 趟`,
          values: `[${frames[i].items.map((v) => v.value).join(', ')}]`,
          description: frames[i].description
        })
      }
    }
    if (passRows.length === 1 && last > 0) {
      passRows.push({
        label: '最终',
        values: `[${frames[last].items.map((v) => v.value).join(', ')}]`,
        description: frames[last].description
      })
    }

    return <>
      <div className="learn-print-algo-head">
        <span>{!spec.title.includes(name) ? `${name} · ${order}` : order}</span>
        <span>共 {last} 步 · 交换 {frames[last].swaps} 次</span>
      </div>
      <ArrayView frames={frames} page={printPage} />
      <div className="md-table-wrap learn-print-algo-table">
        <table>
          <thead>
            <tr>
              <th>阶段</th>
              <th>数组状态</th>
              <th>说明</th>
            </tr>
          </thead>
          <tbody>
            {passRows.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td><code>{row.values}</code></td>
                <td>{row.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {spec.source && <small><RichInline text={spec.source} ctx={ctx} /></small>}
    </>
  }

  const playLabel = playing ? '暂停' : finished ? '重新播放' : '自动播放'
  return <>
    <div className="learn-meter">
      <span>{!spec.title.includes(name) && name + ' · '}{order}</span>
      <progress max={last} value={page} aria-label="排序进度" />
      <span>{page} / {last} 步</span>
    </div>
    <ArrayView frames={frames} page={page} />
    <div className="algorithm-key">
      <span>本步比较</span>
      <span><IconCheck size={13} strokeWidth={2} />已就位</span>
      <span>交换 {frame.swaps} 次</span>
    </div>
    <div className="learn-reading algorithm-reading" role="status" aria-atomic="true">
      <strong>{finished ? '排序完成' : page ? `第 ${frame.pass} 轮` : '初始数组'}</strong>
      {frame.description}
    </div>
    {!isPrint && (
      <div className="learn-actions algorithm-controls" role="group" aria-label="排序演示控制"
        onKeyDown={e => {
          if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          e.stopPropagation()
          move(Math.max(0, Math.min(last, page + (e.key === 'ArrowLeft' ? -1 : 1))))
        }}>
        <button type="button" disabled={page === 0} onClick={() => move(page - 1)}>
          <IconArrowLeft size={14} />上一步
        </button>
        <button type="button" className="learn-main" onClick={() => playing ? move(page) : setPlayhead(finished ? 0 : page)}>
          <svg className="ui-icon" width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d={playing ? 'M4 3h3v10H4zM9 3h3v10H9z' : 'M4 2.5 13 8l-9 5.5z'} />
          </svg>{playLabel}
        </button>
        <button type="button" disabled={finished} onClick={() => move(page + 1)}>
          下一步<IconArrowRight size={14} />
        </button>
        <button type="button" aria-label="重置" title="重置" disabled={!page && !playing} onClick={() => move(0)}>
          <IconRefresh size={15} />
        </button>
      </div>
    )}
    {spec.source && <small><RichInline text={spec.source} ctx={ctx} /></small>}
  </>
}
