import { useEffect, useReducer } from 'react'
import { IconArrowLeft, IconArrowRight } from '../components/Icons'
import { useStore } from '../store'
import { useNoteUi } from '../notes/ui'
import { restoreNoteTabs } from '../notes/tabs'
import { useIndexUi } from '../index/uiState'
import { Trail } from './trail'
import { observeLinks } from './linkedFocus'
import './history.css'

type State = ReturnType<typeof useStore.getState>
const panes = ['.pdf-stage','.md-stage','.chat','.note-reader','.note-text','.wysiwyg-host','.studio-main','.quiz-list','.search-results','.course-page','.notes-list ul','.page.library']
export type Resume = {
  courseTab?: string
  noteMode?: string
  studio: boolean
  studioCourse?: string
  searchRow?: number
  studioTab?: string
  quizId?: string
  mapId?: string
}
const snapshot = (s:State) => {
  const w = s.workspace
  const file = w.activeTab
  const stage = document.querySelector<HTMLElement>('.studio-shell')
  const ui: Resume = {
    courseTab: document.querySelector<HTMLElement>('[data-course-tab]')?.dataset.courseTab,
    noteMode: document.querySelector<HTMLElement>('.note-editor')?.dataset.noteMode,
    studio: !!document.querySelector('.studio-modal-backdrop'),
    studioCourse: stage?.dataset.studioCourse,
    searchRow: useIndexUi.getState().searchOpen ? Number(document.querySelector<HTMLElement>('.search-row.is-active')?.dataset.index ?? 0) : undefined,
    studioTab: stage?.dataset.tab, quizId:stage?.dataset.quiz, mapId:stage?.dataset.map
  }
  const from = document.querySelector<HTMLTextAreaElement>('.note-text')
  const article = document.querySelector<HTMLElement>('.ProseMirror')
  const sel = window.getSelection()
  let caret = from?.selectionStart
  if (article && sel?.rangeCount && article.contains(sel.anchorNode)) {
    const before = document.createRange()
    before.selectNodeContents(article)
    before.setEnd(sel.anchorNode!,sel.anchorOffset)
    caret = before.toString().length
  }
  const page = file ? w.pages[file] ?? 1 : 1
  const label = ui.searchRow !== undefined ? '检索结果' : stage ? '学习工坊' :
    s.view === 'workspace' ? (s.files.find(f=>f.id === file)?.name ?? '学习空间') + ' · 第 ' + page + ' 页' :
    { notes:'笔记', library:'资料', home:'首页', course:'课程详情', courses:'课程' }[s.view]
  return { label, view:s.view, courseId:s.courseId, file, page, session:w.activeSessionId, note:w.activeNoteId,
    tabs:w.tabs, noteTabs:w.noteTabs, panel:w.readerPanel, ui, caret,
    library:s.view === 'library' ? s.library : undefined,
    noteFilter:s.view === 'notes' ? s.noteFilter : undefined,
    scroll: panes.flatMap(selector => {
      const node = document.querySelector(selector)
      return node ? [{selector, top:node.scrollTop, left:node.scrollLeft}] : []
    }) }
}
type Place = ReturnType<typeof snapshot>
const history = new Trail<Place>()
export const resumeEvent = 'carrel:resume'
let restoring = false
let generation = 0

function restore (target:Place) {
  const seq = ++generation
  const s = useStore.getState()
  const available = new Set(s.files.filter(f => !f.missing).map(f => f.id))
  const tabs = target.tabs.filter(id => available.has(id))
  const file = target.file && available.has(target.file) ? target.file : tabs.at(-1) ?? null
  if (file && !tabs.includes(file)) tabs.push(file)
  const notes = restoreNoteTabs({ noteTabs:target.noteTabs, activeNoteId:target.note }, s.notes)
  const library = target.library ?? s.library
  const noteFilter = target.noteFilter ?? s.noteFilter
  const validCourse = (id: string) => ['all', 'filed', 'unfiled'].includes(id) || s.courses.some(c => c.id === id)
  const session = s.sessions.find(t=>t.id===target.session && !t.archivedAt && file && t.scopeFileIds.includes(file))
  useIndexUi.getState().closeSearch()
  s.restoreNavigation({ view:target.view, courseId:target.courseId,
    library:validCourse(library.course) ? library : { ...library, course:'all' },
    noteFilter:validCourse(noteFilter.course) ? noteFilter : { ...noteFilter, course:'all' },
    workspace:{...s.workspace, ...notes, tabs, activeTab:file, activeSessionId:session?.id ?? null,
      readerPanel:target.panel }
  }, target.page)
  if (target.ui.searchRow !== undefined) useIndexUi.getState().openSearch()
  // Wait for React mounts, then restore positions when the lazy page stack has dimensions.
  requestAnimationFrame(() => {
    if (seq !== generation) return
    window.dispatchEvent(new CustomEvent(resumeEvent,{ detail:target.ui }))
    // The course tab / studio modal can mount a frame after the outer view.
    if (target.ui.studioTab) requestAnimationFrame(() => {
      if (seq === generation) window.dispatchEvent(new CustomEvent(resumeEvent,{ detail:target.ui }))
    })
    const start = performance.now()
    const ready = new Set<string>()
    let caretRestored = target.caret === undefined
    const place = () => {
      if (seq !== generation || performance.now()-start > 1800) return
      if (!caretRestored) {
        const field = document.querySelector<HTMLTextAreaElement>('.note-text')
        const article = document.querySelector<HTMLElement>('.ProseMirror')
        if (field) { field.setSelectionRange(target.caret!,target.caret!); caretRestored=true }
        if (article) {
          let offset = target.caret!
          const walk = document.createTreeWalker(article,NodeFilter.SHOW_TEXT)
          for (let n=walk.nextNode(); n; n=walk.nextNode()) {
            if (offset <= n.textContent!.length) { window.getSelection()?.collapse(n,offset); caretRestored=true; break }
            offset -= n.textContent!.length
          }
        }
      }
      for (const { selector, top, left } of target.scroll) {
        if (ready.has(selector)) continue
        const node = document.querySelector(selector)
        if (!node || (selector === '.pdf-stage' && !node.querySelector('[data-pdf-page]'))) continue
        node.scrollTo({top,left,behavior:'instant'})
        if (Math.abs(node.scrollTop-top) < 2) ready.add(selector)
      }
      if (ready.size !== target.scroll.length || !caretRestored) requestAnimationFrame(place)
    }
    // The filtered table is ready on mount. Restore it before the first visible jump.
    if (target.view === 'library' || target.view === 'notes') place()
    else requestAnimationFrame(()=>requestAnimationFrame(place))
  })
}

export function History () {
  const [,refresh] = useReducer(x=>x+1,0)
  const streaming = useStore(s => !!s.streaming)
  const move = async (dir:'back'|'forward') => {
    const s = useStore.getState()
    if (s.streaming || restoring) return
    const valid = (p:Place) =>
      !(p.view === 'workspace' && p.file && !s.files.some(f=>f.id===p.file && !f.missing)) &&
      !(p.view === 'course' && p.courseId && !s.courses.some(c=>c.id===p.courseId))
    const target = history.peek(dir, valid)
    if (!target) {
      refresh()
      return s.notify('这处记录已不可用')
    }
    const seq = ++generation
    const from = snapshot(s)
    if (target.file && target.view === 'workspace') {
      try {
        if (!await s.prepareFile(target.file)) return
      } catch {
        if (seq === generation) s.notify('无法加载历史记录中的资料，请重试。', 'error')
        return
      }
    }
    // An intervening click, scroll, or new turn supersedes the pending restore.
    if (seq !== generation || useStore.getState().streaming || history[dir].at(-1) !== target) return
    restoring = true
    try {
      history.step(dir, from, valid)
      restore(target)
    } finally {
      restoring = false
      refresh()
    }
  }
  useEffect(()=>{
    let last: Place | undefined
    const record = (s:State) => {
      if (restoring || !s.hydrated) return
      const from = snapshot(s)
      if (last && last.view === from.view && last.courseId === from.courseId && last.file === from.file && last.note === from.note &&
        last.session === from.session && last.page === from.page && last.tabs === from.tabs) return
      last = from
      history.visit(from)
      refresh()
    }
    const before = (event: Event) => {
      if (!(event.target instanceof Element)) return
      last = undefined
      generation++
      if (event.target.closest('.cite,.evidence-jump,[data-ref],.ref-chip,.msg-note-chip,.reader-backlinks button,.rel-quote-row,.rel-card-head,.studio-source-chip,.doubt-jump,.search-row,[data-nav-jump],.tool[aria-label="下一页"],.tool[aria-label="上一页"]')) record(useStore.getState())
    }
    const key = (e:KeyboardEvent) => {
      if (e.key==='Enter' && useIndexUi.getState().searchOpen) { last=undefined; record(useStore.getState()) }
      if (!e.altKey || !['ArrowLeft','ArrowRight'].includes(e.key) || e.defaultPrevented || e.isComposing) return
      e.preventDefault()
      if (document.querySelector('dialog:modal, [aria-modal="true"]')) return
      move(e.key==='ArrowLeft'?'back':'forward')
    }
    const stop = useStore.subscribe((s,p)=>{
      if (restoring || !p.hydrated) return
      if (s.view!==p.view || s.workspace.activeTab!==p.workspace.activeTab ||
        (p.view === 'workspace' && s.workspace.tabs.length !== p.workspace.tabs.length) ||
        s.workspace.activeNoteId!==p.workspace.activeNoteId || s.courseId!==p.courseId ||
        (s.workspace.activeSessionId!==p.workspace.activeSessionId && !s.streaming)) {
        if (!last || last.courseId !== p.courseId) record(p)
      }
    })
    const focus = useNoteUi.subscribe((s,p)=>{ if (!last && s.focus && s.focus!==p.focus) record(useStore.getState()) })
    const off = observeLinks()
    const stopScroll = () => { generation++ }
    window.addEventListener('wheel',stopScroll,{passive:true})
    window.addEventListener('click',before,true)
    window.addEventListener('keydown',key,true)
    return ()=>{ stop(); focus(); off(); window.removeEventListener('wheel',stopScroll); window.removeEventListener('click',before,true); window.removeEventListener('keydown',key,true) }
  },[])
  const back = history.back.at(-1), next = history.forward.at(-1)
  return <div className="trail" role="group" aria-label="浏览历史">
    <button type="button" className="icon-btn" aria-label="返回上一位置" title={'返回'+(back?.label ?? '')+' (Alt+←)'} disabled={streaming || !back} onClick={()=>move('back')}>
      <IconArrowLeft size={18} />
    </button>
    <button type="button" className="icon-btn" aria-label="前进到下一位置" title={'前进'+(next?.label ?? '')+' (Alt+→)'} disabled={streaming || !next} onClick={()=>move('forward')}>
      <IconArrowRight size={18} />
    </button>
  </div>
}
