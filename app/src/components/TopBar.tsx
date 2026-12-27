import { useStore, type View } from '../store'
import { IconSearch } from './Icons'
import { History } from '../navigation/History'
// >>> integration:unified-content-index
import { useIndexUi } from '../index/uiState'
// <<< integration:unified-content-index

const ITEMS = [
  { id: 'home', label: '首页' },
  { id: 'courses', label: '课程' },
  { id: 'library', label: '资料' },
  { id: 'notes', label: '笔记' }
] as const

export function TopBar ({ view }: { view: View }) {
  const courseId = useStore(s => s.courseId)
  const origin = useStore(s => s.unfiledOrigin)
  const current = view === 'course' ? (courseId ? 'courses' : origin) : view
  const files = useStore((s) => s.files)
  const activeTab = useStore((s) => s.workspace.activeTab)
  const setView = useStore((s) => s.setView)
  const openSettings = useStore((s) => s.openSettings)
  const activeFile = activeTab ? files.find((item) => item.id === activeTab) : null

  return (
    <header className="topbar">
      <div className="topbar-start">
        <button type="button" className="brand" aria-label="Carrel，返回首页" onClick={() => setView('home')}>
          <img src="icons/carrel-emblem.png" className="brand-emblem" alt="" />
          <span className="brand-name">Carrel</span>
        </button>
        <History />
      </div>

      <nav className="nav" aria-label="主导航">
        {ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={current === item.id ? 'page' : undefined}
            onClick={() => setView(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="top-actions">
        {activeFile && view !== 'workspace' ? (
          <button
            type="button"
            className="btn btn-small topbar-resume"
            title={`回到学习空间：${activeFile.name}`}
            onClick={() => setView('workspace')}
          >
            <span className="topbar-resume-dot" aria-hidden="true" />
            返回学习空间
          </button>
        ) : null}
        {/* >>> integration:unified-content-index */}
        <button
          type="button"
          className="btn btn-ghost topbar-search-btn"
          title="统一内容检索（Ctrl/Cmd + Shift + F）"
          onClick={() => useIndexUi.getState().openSearch()}
        >
          <IconSearch size={14} />
          <span>检索</span>
        </button>
        {/* <<< integration:unified-content-index */}
        <button type="button" className="btn btn-ghost" onClick={() => openSettings()}>
          模型服务
        </button>
      </div>
    </header>
  )
}
