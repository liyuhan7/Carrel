import { useEffect, useRef, useState } from 'react'
import { useStore } from './store'
import { courseForImport } from './courses/import'
import { TopBar } from './components/TopBar'
import { QuickStart, steps } from './components/QuickStart'
import { HomePage } from './components/HomePage'
import { CoursesPage } from './components/CoursesPage'
import { LibraryPage } from './components/LibraryPage'
import { CourseOptions } from './components/CourseFilter'
import { Select } from './components/Select'
import { NotesPage } from './components/NotesPage'
import { Workspace } from './components/Workspace'
import { SettingsModal } from './components/SettingsModal'
import { Toasts } from './components/Toasts'
import { ActionDialog } from './components/ActionDialog'
import { NewNoteDialog } from './components/NewNoteDialog'
import { EditMenu } from './components/EditMenu'
import type { SaveDecision } from './types'
// >>> integration:unified-content-index
import { SearchPanel } from './index/SearchPanel'
import { useIndexRuntime } from './index/runtime'
// <<< integration:unified-content-index

function LibraryImportDialog ({ paths, onClose }: { paths: string[]; onClose: () => void }) {
  const [courseId, setCourseId] = useState<string | null>(null)
  const startImport = () => {
    onClose()
    const state = useStore.getState()
    if (paths.length) void state.importPaths(paths, courseId)
    else void state.importDialog(courseId)
  }
  const startFolderImport = () => {
    onClose()
    void useStore.getState().importFolderDialog(courseId)
  }
  return (
    <ActionDialog
      title="导入资料"
      action={paths.length ? `导入 ${paths.length} 项` : '选择文件'}
      extraAction={!paths.length ? (
        <button type="button" className="btn action-extra" onClick={startFolderImport}>
          选择文件夹
        </button>
      ) : undefined}
      onClose={onClose}
      onConfirm={startImport}
    >
      <label className="field">
        <span>导入到课程</span>
        <Select data-dialog-input className="note-course-select" value={courseId ?? ''}
          onChange={event => setCourseId(event.target.value || null)}>
          <option value="">未分类</option>
          <CourseOptions />
        </Select>
      </label>
    </ActionDialog>
  )
}

export default function App () {
  const hydrated = useStore((s) => s.hydrated)
  const currentView = useStore((s) => s.view)
  const firstLaunch = useStore(s => s.firstLaunch)
  const [tour, setTour] = useState<number>()
  // Preview real pages without recording visits or resetting library filters.
  const step = tour ?? (firstLaunch ? 0 : -1)
  const view = step >= 0 ? steps[step].view : currentView
  const settingsOpen = useStore((s) => s.settingsOpen)
  const [dragging, setDragging] = useState(false)
  const [libraryImport, setLibraryImport] = useState<string[] | null>(null)
  const dragTimeout = useRef<number | undefined>(undefined)
  const [loadError, setLoadError] = useState('')
  const [restoring, setRestoring] = useState(false)
  const [confirmRestore, setConfirmRestore] = useState(false)
  const [saveFailure, setSaveFailure] = useState<number | null>(null)
  const [interruptPrompt, setInterruptPrompt] = useState<number | null>(null)
  // >>> integration:unified-content-index
  useIndexRuntime()
  // <<< integration:unified-content-index

  useEffect(() => {
    if (!dragging) return
    const controller = new AbortController()
    const { signal } = controller
    const clear = () => setDragging(false)
    window.addEventListener('blur', clear, { signal })
    window.addEventListener('dragend', clear, { signal, capture: true })
    window.addEventListener('drop', clear, { signal, capture: true })
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape') clear()
    }, { signal, capture: true })
    return () => {
      controller.abort()
      window.clearTimeout(dragTimeout.current)
    }
  }, [dragging])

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
      // The one-second idle period includes the fade, even when motion is reduced.
      const duration = reducedMotion.matches ? 0 : 150
      fades.set(target, target.animate(
        [{ '--scroll-thumb-opacity': '1' }, { '--scroll-thumb-opacity': '0' }],
        { delay: 1000 - duration, duration, fill: 'backwards' }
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
    const offFailure = window.cs.onSaveFailure(setSaveFailure)
    const offInterrupt = window.cs.onInterruptPrompt(setInterruptPrompt)
    const offFlush = window.cs.onFlush(async () => {
      setInterruptPrompt(null)
      setSaveFailure(null)
      await ready
      const state = useStore.getState()
      // The recovery screen has no editable document to flush on exit.
      return !state.hydrated || state.flushState()
    })
    return () => {
      offFailure()
      offInterrupt()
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
        if (state.view === 'library') setLibraryImport([])
        else void state.importDialog(courseForImport(state))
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
      setConfirmRestore(false)
      if (restoring) return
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
            <button className="btn" aria-haspopup="dialog" disabled={restoring} aria-busy={restoring} onClick={() => setConfirmRestore(true)}>
              {restoring ? '恢复中…' : '恢复备份'}
            </button>
            <button className="btn" onClick={() => void window.cs.showDataFolder()}>打开存档目录</button>
          </div>
        </div>
        {confirmRestore && (
          <ActionDialog
            title="恢复上一次备份？" action="恢复备份" danger
            onClose={() => setConfirmRestore(false)} onConfirm={() => void restore()}
          >
            <p>备份之后的修改可能无法找回。损坏的原文件将另存到存档目录。</p>
          </ActionDialog>
        )}
      </main>
    )
  }
  if (!hydrated) return <div className="boot" role="status" aria-busy="true">正在打开学习空间…</div>

  const resolveFailure = (choice: SaveDecision) => {
    if (saveFailure === null) return
    window.cs.resolveSaveFailure(saveFailure, choice)
    setSaveFailure(null)
  }

  const resolveInterrupt = (choice: 'cancel' | 'exit') => {
    if (interruptPrompt === null) return
    window.cs.resolveInterruptPrompt(interruptPrompt, choice)
    setInterruptPrompt(null)
  }

  return (
    <div
      className={`app${dragging ? ' is-dragging' : ''}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) {
          if (dragging) setDragging(false)
          return
        }
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        if (!dragging) setDragging(true)
        // External drags can be cancelled outside Electron without a dragend.
        window.clearTimeout(dragTimeout.current)
        dragTimeout.current = window.setTimeout(() => setDragging(false), 1500)
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
          setDragging(false)
        }
      }}
      onDrop={(event) => {
        setDragging(false)
        // Do not let a dropped URL navigate the Electron window away from Carrel.
        if (!event.dataTransfer.files.length && event.dataTransfer.types.includes('text/uri-list') &&
          !(event.target instanceof Element && event.target.closest('textarea,input,[contenteditable=true]'))) {
          event.preventDefault()
        }
        if (!event.dataTransfer.files.length || event.defaultPrevented) return
        event.preventDefault()
        const paths = Array.from(event.dataTransfer.files).map((file) => window.cs.pathForFile(file)).filter(Boolean)
        if (paths.length) {
          const state = useStore.getState()
          if (state.view === 'library') setLibraryImport(paths)
          else void state.importPaths(paths, courseForImport(state))
        }
      }}
    >
      <TopBar view={view} />
      <main className="view">
        {view === 'home' && <HomePage onTour={() => setTour(0)} />}
        {(view === 'courses' || view === 'course') && <CoursesPage />}
        {view === 'workspace' && <Workspace touring={step >= 0} />}
        {view === 'library' && <LibraryPage onImport={() => setLibraryImport([])} />}
        {view === 'notes' && <NotesPage />}
      </main>
      {step >= 0 && <QuickStart index={step} onStep={setTour} onClose={() => {
        setTour(-1)
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.home-head [aria-haspopup="dialog"]')?.focus())
      }} />}
      <NewNoteDialog />
      {libraryImport && <LibraryImportDialog paths={libraryImport} onClose={() => setLibraryImport(null)} />}
      {dragging && <div className="drop-hint" role="status">松开鼠标导入资料或文件夹</div>}
      {settingsOpen && <SettingsModal />}
      {/* >>> integration:unified-content-index */}
      <SearchPanel />
      {/* <<< integration:unified-content-index */}
      <Toasts />
      <EditMenu />
      {interruptPrompt !== null && (
        <ActionDialog
          title="要中断生成并退出吗？" action="中断并退出" cancelLabel="继续等待" danger
          onClose={() => resolveInterrupt('cancel')} onConfirm={() => resolveInterrupt('exit')}
        >
          <p>AI 正在生成内容。现在退出会中断生成，已收到的对话内容会保留。下次打开时，你可以在原会话中重新尝试。</p>
        </ActionDialog>
      )}
      {saveFailure !== null && (
        <ActionDialog
          title="未能保存到本地" action="重试保存" cancelLabel="返回编辑"
          onClose={() => resolveFailure('cancel')} onConfirm={() => resolveFailure('retry')}
          extraAction={
            <button className="btn btn-danger action-extra" type="button" onClick={() => resolveFailure('discard')}>
              不保存并退出
            </button>
          }
        >
          <p>请检查磁盘空间和写入权限后重试，或返回编辑并备份内容。直接退出可能丢失最近的修改。</p>
        </ActionDialog>
      )}
    </div>
  )
}
