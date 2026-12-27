import { useLayoutEffect, useRef } from 'react'
import { useStore, type View } from '../store'
import { IconClose } from './Icons'
import './quick-start.css'

export const steps = [
  { view: 'home', target: '.home-head .btn-primary', title: '从首页开始学习',
    text: '在这里导入第一份课件。以后回到首页，就能从上次读到的位置继续。' },
  { view: 'courses', target: '.courses-page .page-head .btn-primary', title: '按学期管理课程',
    text: '点「新建课程」，填入课程名并选择学期。之后就能把资料和笔记放在同一门课下。' },
  { view: 'library', target: '.library .page-head .btn-primary', title: '集中管理资料',
    text: '在「资料」页导入时，可以先选择所属课程，也可以暂不分类。打开一份资料就能进入学习空间。' },
  { view: 'workspace', target: '.reader-pane .tab-add, [title="展开课件阅读"]', title: '左侧阅读课件',
    text: '点加号可再打开一份资料。阅读时按 Ctrl + F 查找文字，按住 Ctrl 滚动鼠标缩放。' },
  { view: 'workspace', target: '.composer-box, [title="展开 AI 学习助手"]', title: '结合原文提问',
    text: '打开资料后，选中一段文字，在这里输入问题。点击回答中的引用页码，就能回到原文核对。' },
  { view: 'workspace', target: '.note-tab-add, [title="展开笔记"]', title: '边读边记',
    text: '点加号新建笔记，或在 AI 回答下方选择「整理到笔记」。保留来源，复习时就能跳回原文。' },
  { view: 'notes', target: '.notes-page .page-head .btn-primary', title: '随时整理笔记',
    text: '在「笔记」页新建或打开笔记就能直接编辑。点击右上角的「…」可切换到 Markdown 源码。' },
  { view: 'home', target: '.topbar-search-btn', title: '跨资料、会话和笔记检索',
    text: '按 Ctrl + Shift + F 搜索标题和正文。同一来源的匹配句会归在一起，点左右箭头逐条查看。' }
] satisfies { view: View; target: string; title: string; text: string }[]

interface Props {
  index: number
  onStep: (step: number) => void
  onClose: () => void
}

export function QuickStart ({ index, onStep, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const ring = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const step = steps[index]
  const last = index === steps.length - 1

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    element.querySelector<HTMLButtonElement>('.btn-primary')?.focus()
    return () => element.close()
  }, [])

  useLayoutEffect(() => {
    const panel = card.current!
    const spot = ring.current!
    const place = () => {
      const target = document.querySelector<HTMLElement>(step.target)
      const box = target?.getBoundingClientRect()
      if (!box?.width || !box.height) {
        spot.hidden = true
        panel.removeAttribute('style')
        return
      }
      spot.hidden = false
      const pad = 5
      Object.assign(spot.style, {
        left: box.left - pad + 'px', top: box.top - pad + 'px',
        width: box.width + pad * 2 + 'px', height: box.height + pad * 2 + 'px'
      })
      const center = box.left + box.width / 2
      const left = Math.max(16, Math.min(center - panel.offsetWidth / 2, innerWidth - panel.offsetWidth - 16))
      const below = box.bottom + 24 + panel.offsetHeight < innerHeight - 12
      const top = below ? box.bottom + 24 : box.top - panel.offsetHeight - 24
      panel.dataset.side = below ? 'below' : 'above'
      panel.style.left = left + 'px'
      panel.style.top = Math.max(12, Math.min(top, innerHeight - panel.offsetHeight - 12)) + 'px'
      panel.style.setProperty('--pointer', Math.max(22, Math.min(center - left, panel.offsetWidth - 22)) + 'px')
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(panel)
    // The target may move without resizing when the three panes settle.
    for (let node = document.querySelector(step.target); node; node = node.parentElement) observer.observe(node)
    window.addEventListener('resize', place)
    document.addEventListener('scroll', place, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, true)
    }
  }, [step])

  const next = () => {
    if (!last) return onStep(index + 1)
    onClose()
    void useStore.getState().importDialog()
  }

  return (
    <dialog ref={dialog} className="quick-start" aria-labelledby="tour-title" aria-describedby="tour-description"
      onCancel={event => { event.preventDefault(); onClose() }}
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'ArrowLeft' && index > 0) onStep(index - 1)
        if (event.key === 'ArrowRight' && !last) onStep(index + 1)
      }}>
      <div className="tour-ring" ref={ring} />
      <div className="tour-card" ref={card}>
        <header>
          <span>新手引导　{index + 1} / {steps.length}</span>
          <button type="button" className="icon-btn" aria-label="关闭引导" onClick={onClose}><IconClose size={15} /></button>
        </header>
        <div aria-live="polite" aria-atomic="true">
          <h2 id="tour-title">{step.title}</h2>
          <p id="tour-description">{step.text}</p>
        </div>
        <footer>
          <button type="button" className="link" onClick={onClose}>{last ? '完成' : '跳过'}</button>
          {index > 0 && <button type="button" className="btn btn-small" onClick={() => onStep(index - 1)}>上一步</button>}
          <button type="button" className="btn btn-small btn-primary" autoFocus onClick={next}>{last ? '导入资料' : '下一步'}</button>
        </footer>
      </div>
    </dialog>
  )
}
