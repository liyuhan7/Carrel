import { useEffect, useState } from 'react'
import { useStore } from './store'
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
  const saveFailed = useStore((s) => s.saveStatus === 'error')
  const [loadFailed, setLoadFailed] = useState(false)
  const view = useStore((s) => s.view)
  const settingsOpen = useStore((s) => s.settingsOpen)
  const [dragging, setDragging] = useState(false)
  // >>> integration:unified-content-index
  useIndexRuntime()
  // <<< integration:unified-content-index

  useEffect(() => {
    void useStore.getState().hydrate().catch((error) => {
      console.error('[store] load failed', error)
      setLoadFailed(true)
    })
    const off = window.cs.onAI((event) => useStore.getState().handleAIEvent(event))
    const offFlush = window.cs.onFlush(() => useStore.getState().flush())
    return () => {
      off()
      offFlush()
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      if (!mod || document.querySelector('dialog[open]')) return
      const state = useStore.getState()
      if (!state.hydrated) return
      if (event.key.toLowerCase() === 'o') {
        event.preventDefault()
        void state.importDialog()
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
        void state.flush()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (loadFailed) return (
    <div className="boot" role="alert">
      <div>
        <p>无法打开本地学习空间。已暂停保存，原数据未被覆盖。</p>
        <button className="btn" onClick={() => window.location.reload()}>重新加载</button>
      </div>
    </div>
  )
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
          void state.importPaths(paths, state.view === 'course' ? state.courseId : null)
        }
      }}
    >
      <TopBar />
      {saveFailed && (
        <div className="save-warning" role="alert">
          <span>本地保存失败。更改仍在当前窗口，请检查磁盘空间和写入权限后重试。</span>
          <button className="btn btn-small" onClick={() => void useStore.getState().flush()}>重试保存</button>
        </div>
      )}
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
