import { useEffect, useState } from 'react'
import { useStore } from './store'
import { courseForImport } from './courses/import'
import { TopBar } from './components/TopBar'
import { HomePage } from './components/HomePage'
import { CoursesPage } from './components/CoursesPage'
import { CoursePage } from './components/CoursePage'
import { LibraryPage } from './components/LibraryPage'
import { NotesPage } from './components/NotesPage'
import { Workspace } from './components/Workspace'
import { SettingsModal } from './components/SettingsModal'
import { Toasts } from './components/Toasts'
// >>> integration:unified-content-index
import { SearchPanel } from './index/SearchPanel'
import { useIndexRuntime } from './index/runtime'
// <<< integration:unified-content-index

export default function App () {
  const hydrated = useStore((s) => s.hydrated)
  const view = useStore((s) => s.view)
  const settingsOpen = useStore((s) => s.settingsOpen)
  const [dragging, setDragging] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [restoring, setRestoring] = useState(false)
  // >>> integration:unified-content-index
  useIndexRuntime()
  // <<< integration:unified-content-index

  useEffect(() => {
    // Scroll events don't bubble. Track each pane independently, including dialogs.
    const fades = new WeakMap<HTMLElement, Animation>()
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onScroll = ({ target }: Event) => {
      if (!(target instanceof HTMLElement)) return
      const fade = fades.get(target)
      if (fade?.playState === 'running') {
        fade.currentTime = 0
        return
      }
      // Backwards fill shows the thumb immediately and holds it through short pauses.
      fades.set(target, target.animate(
        [{ '--scroll-thumb-opacity': '1' }, { '--scroll-thumb-opacity': '0' }],
        { delay: 600, duration: reducedMotion.matches ? 0 : 150, fill: 'backwards' }
      ))
    }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', onScroll, true)
  }, [])

  useEffect(() => {
    const ready = useStore.getState().hydrate().catch(() => {
      setLoadError('请检查存档文件及读取权限，然后重试。原存档未被覆盖。')
    })
    const off = window.cs.onAI((event) => useStore.getState().handleAIEvent(event))
    const offFlush = window.cs.onFlush(async () => {
      await ready
      const state = useStore.getState()
      // The recovery screen has no editable document to flush on exit.
      return !state.hydrated || state.flushState()
    })
    return () => {
      offFlush()
      off()
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      if (!mod) return
      const state = useStore.getState()
      if (!state.hydrated) return
      if (event.key.toLowerCase() === 'o') {
        event.preventDefault()
        void state.importDialog(courseForImport(state))
      } else if (event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (!state.workspace.activeTab) {
          state.notify('先打开一份资料', 'error')
          return
        }
        if (state.view !== 'workspace') state.setView('workspace')
        state.focusComposer()
      } else if (event.key.toLowerCase() === 's') {
        event.preventDefault()
        void state.flushState()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!hydrated && loadError) {
    const restore = async () => {
      if (!confirm('恢复上一次备份？备份之后的修改可能不在其中。损坏的原文件将另存到存档目录。')) return
      setRestoring(true)
      try {
        await window.cs.restoreBackup()
        window.location.reload()
      } catch {
        setLoadError('未能恢复备份。请检查存档目录中的 state.json 和 state.json.bak，或重试打开。')
        setRestoring(false)
      }
    }
    return (
      <main className="boot">
        <div className="empty-block">
          <h2>无法打开学习存档</h2>
          <p role="alert">{loadError}</p>
          <div className="row">
            <button className="btn btn-primary" disabled={restoring} onClick={() => window.location.reload()}>重试打开</button>
            <button className="btn" disabled={restoring} onClick={() => void restore()}>恢复备份</button>
            <button className="btn" onClick={() => void window.cs.showDataFolder()}>打开存档目录</button>
          </div>
        </div>
      </main>
    )
  }
  if (!hydrated) return <div className="boot">正在打开学习空间…</div>

  return (
    <div
      className={`app${dragging ? ' is-dragging' : ''}`}
      onDragOver={(event) => {
        event.preventDefault()
        if (!dragging) setDragging(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target) setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        const paths = Array.from(event.dataTransfer.files).map((file) => window.cs.pathForFile(file)).filter(Boolean)
        if (paths.length) {
          const state = useStore.getState()
          void state.importPaths(paths, courseForImport(state))
        }
      }}
    >
      <TopBar />
      <main className="view">
        {view === 'home' && <HomePage />}
        {view === 'courses' && <CoursesPage />}
        {view === 'course' && <CoursePage />}
        {view === 'workspace' && <Workspace />}
        {view === 'library' && <LibraryPage />}
        {view === 'notes' && <NotesPage />}
      </main>
      {dragging && <div className="drop-hint">松开即可导入</div>}
      {settingsOpen && <SettingsModal />}
      {/* >>> integration:unified-content-index */}
      <SearchPanel />
      {/* <<< integration:unified-content-index */}
      <Toasts />
    </div>
  )
}
