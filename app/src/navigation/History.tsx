import { useEffect, useReducer } from 'react'
import { IconArrowLeft, IconArrowRight } from '../components/Icons'
import { useStore } from '../store'
import { useIndexUi } from '../index/uiState'
import { Trail, historyShortcut } from './trail'
import { observeLinks } from './linkedFocus'
import './history.css'

type State = ReturnType<typeof useStore.getState>
const panes = ['.pdf-stage','.md-stage','.chat','.note-reader','.note-text','.wysiwyg-host','.studio-main','.quiz-list','.search-results','.home-main','.home-side','.course-book-grid','.course-directory-scroll','.course-page','.notes-list ul','.library-list']
// These controls navigate to a source, even when the outer view stays the same.
const jumps = [
  '[data-ref]', '.ref-chip', '.msg-note-chip', '.reader-backlinks button',
  '.rel-quote-row', '.rel-card-head', '.rel-item:not(.is-active)', '.ann-link', '.ann-main',
  '.studio-source-chip', '.doubt-jump', '.search-row', '[data-nav-jump]', '.session-menu-item:not(.is-active)'
].join(',')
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
  const file = s.view === 'workspace' ? w.activeTab : null
  const note = s.view === 'workspace' || s.view === 'notes' ? w.activeNoteId : null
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
    s.view === 'workspace' ? (file ? (s.files.find(f=>f.id === file)?.name ?? '学习空间') + ' · 第 ' + page + ' 页' : '学习空间') :
    { notes:'笔记', library:'资料', home:'首页', course:'课程详情', courses:'课程' }[s.view]
  return { label, view:s.view, courseId:s.courseId, file, page, session:w.activeSessionId, note,
    panel:w.readerPanel, ui, caret,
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

function reachable (p: Place, s: State) {
  if (p.view === 'course' && p.courseId && !s.courses.some(c => c.id === p.courseId)) return false
  if (p.file && !s.files.some(f => f.id === p.file && !f.missing)) return false
  // A page visit can still return to the workspace itself, even with no tabs.
  if (p.view !== s.view || p.ui.studio || p.ui.searchRow !== undefined) return true
  const w = s.workspace
  if (p.file && !w.tabs.includes(p.file)) return false
  if (!p.note || w.noteTabs?.includes(p.note)) return true
  // A closed note doesn't invalidate a jump to a different document or page.
  return p.view === 'workspace' && (p.file !== w.activeTab || p.session !== w.activeSessionId ||
    p.page !== (p.file ? w.pages[p.file] ?? 1 : 1))
}

function destination (dir: 'back' | 'forward', s: State) {
  const stack = history[dir]
  for (let i = stack.length - 1; i >= 0; i--) {
    if (reachable(stack[i], s)) return stack[i]
  }
}

function restore (target:Place) {
  const seq = ++generation
  const s = useStore.getState()
  // History may focus an open tab, but must never replace the user's tab lists.
  const workspace = { ...s.workspace }
  const file = target.file
  const sameFile = file !== null && workspace.tabs.includes(file)
  if (sameFile) {
    workspace.activeTab = file
    workspace.activeSessionId = s.sessions.find(t => t.id === target.session &&
      !t.archivedAt && t.scopeFileIds.includes(file))?.id ?? null
    workspace.readerPanel = target.panel
  }
  if (target.note && workspace.noteTabs?.includes(target.note) && s.notes.some(n => n.id === target.note)) {
    workspace.activeNoteId = target.note
  }
  const sameNote = workspace.activeNoteId === target.note
  const ui = sameNote ? target.ui : { ...target.ui, noteMode: undefined }
  const scroll = target.scroll.filter(({ selector }) => {
    if (selector === '.pdf-stage' || selector === '.md-stage') return sameFile
    if (selector === '.chat') return sameFile && workspace.activeSessionId === target.session
    if (selector === '.note-reader' || selector === '.note-text' || selector === '.wysiwyg-host') return sameNote
    return true
  })
  const library = target.library ?? s.library
  const noteFilter = target.noteFilter ?? s.noteFilter
  const validCourse = (id: string) => ['all', 'filed', 'unfiled'].includes(id) || s.courses.some(c => c.id === id)
  useIndexUi.getState().closeSearch()
  s.restoreNavigation({ view:target.view, courseId:target.courseId,
    library:validCourse(library.course) ? library : { ...library, course:'all' },
    noteFilter:validCourse(noteFilter.course) ? noteFilter : { ...noteFilter, course:'all' },
    workspace
  }, sameFile ? target.page : undefined)
  if (target.ui.searchRow !== undefined) useIndexUi.getState().openSearch()
  // Wait for React mounts, then restore positions when the lazy page stack has dimensions.
  requestAnimationFrame(() => {
    if (seq !== generation) return
    window.dispatchEvent(new CustomEvent(resumeEvent,{ detail:ui }))
    // The course tab / studio modal can mount a frame after the outer view.
    if (target.ui.studioTab) requestAnimationFrame(() => {
      if (seq === generation) window.dispatchEvent(new CustomEvent(resumeEvent,{ detail:ui }))
    })
    const start = performance.now()
    const ready = new Set<string>()
    let caretRestored = !sameNote || target.caret === undefined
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
      for (const { selector, top, left } of scroll) {
        if (ready.has(selector)) continue
        const node = document.querySelector(selector)
        if (!node || (selector === '.pdf-stage' && !node.querySelector('[data-pdf-page]'))) continue
        node.scrollTo({top,left,behavior:'instant'})
        if (Math.abs(node.scrollTop-top) < 2) ready.add(selector)
      }
      if (ready.size !== scroll.length || !caretRestored) requestAnimationFrame(place)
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
    const target = destination(dir, s)
    if (!target) return
    const seq = ++generation
    const from = snapshot(s)
    if (target.file && s.workspace.tabs.includes(target.file)) {
      try {
        if (!await s.prepareFile(target.file)) return
      } catch {
        if (seq === generation) s.notify('无法加载历史记录中的资料，请重试。', 'error')
        return
      }
    }
    // An intervening click, scroll, or new turn supersedes the pending restore.
    const latest = useStore.getState()
    if (seq !== generation || latest.streaming || destination(dir, latest) !== target) return
    restoring = true
    try {
      history.step(dir, from, p => reachable(p, latest))
      restore(target)
    } finally {
      restoring = false
      refresh()
    }
  }
  useEffect(()=>{
    let jumpOrigin: Place | undefined
    const record = (s:State) => {
      if (restoring || !s.hydrated) return
      const from = snapshot(s)
      history.visit(from)
      refresh()
      return from
    }
    const isMac = /mac/i.test(navigator.platform || navigator.userAgent)
    const before = (event: Event) => {
      if (!(event.target instanceof Element)) return
      generation++
      const target = event.target.closest<HTMLElement>(jumps)
      if (!target || target.matches(':disabled, [aria-disabled="true"], .is-unverified')) {
        jumpOrigin = undefined
        return
      }
      if (target.closest('dialog:modal, [aria-modal="true"]') &&
          !target.matches('.search-row, .studio-source-chip, [data-nav-jump]')) {
        jumpOrigin = undefined
        return
      }
      const fileId = target.dataset.fileId
      if (fileId && !useStore.getState().files.some(f => f.id === fileId && !f.missing)) {
        jumpOrigin = undefined
        return
      }
      jumpOrigin = record(useStore.getState())
    }
    const key = (e:KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement &&
          useIndexUi.getState().searchOpen && document.querySelector('.search-row.is-active')) {
        jumpOrigin = record(useStore.getState())
      } else {
        jumpOrigin = undefined
      }
      const editable = e.target instanceof Element && !!e.target.closest('input, textarea, [contenteditable="true"]')
      const dir = historyShortcut(e, { isMac, editable })
      if (!dir) return
      e.preventDefault()
      if (document.querySelector('dialog:modal, [aria-modal="true"]')) return
      move(dir)
    }
    const stop = useStore.subscribe((s,p)=>{
      if (restoring || !p.hydrated) return
      // Changing or closing a tab can also change the active chat. None of
      // those workspace updates is a page visit or should erase Forward.
      if (s.view === p.view && !(s.view === 'course' && s.courseId !== p.courseId)) return
      if (jumpOrigin?.view !== p.view || jumpOrigin.courseId !== p.courseId) record(p)
      jumpOrigin = undefined
    })
    const off = observeLinks()
    const followDocument = () => { record(useStore.getState()) }
    window.addEventListener('carrel:follow-document', followDocument)
    const stopScroll = () => { generation++ }
    window.addEventListener('wheel',stopScroll,{passive:true})
    window.addEventListener('click',before,true)
    window.addEventListener('keydown',key,true)
    return () => {
      stop()
      off()
      window.removeEventListener('carrel:follow-document', followDocument)
      window.removeEventListener('wheel', stopScroll)
      window.removeEventListener('click', before, true)
      window.removeEventListener('keydown', key, true)
    }
  },[])
  const back = useStore(s => destination('back', s))
  const next = useStore(s => destination('forward', s))
  return <div className="trail" role="group" aria-label="浏览历史">
    <button type="button" className="icon-btn" aria-label="返回上一位置" title={'返回'+(back?.label ?? '')+' (Alt+←)'} disabled={streaming || !back} onClick={()=>move('back')}>
      <IconArrowLeft size={18} />
    </button>
    <button type="button" className="icon-btn" aria-label="前进到下一位置" title={'前进'+(next?.label ?? '')+' (Alt+→)'} disabled={streaming || !next} onClick={()=>move('forward')}>
      <IconArrowRight size={18} />
    </button>
  </div>
}
