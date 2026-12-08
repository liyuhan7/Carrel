import { useStore } from '../store'
// >>> integration:unified-content-index
import { useIndexUi } from '../index/uiState'
// <<< integration:unified-content-index

const ITEMS = [
  { id: 'home', label: '首页' },
  { id: 'courses', label: '课程' },
  { id: 'library', label: '资料' },
  { id: 'notes', label: '笔记' }
] as const

export function TopBar () {
  const view = useStore((s) => s.view)
  const files = useStore((s) => s.files)
  const activeTab = useStore((s) => s.workspace.activeTab)
  const setView = useStore((s) => s.setView)
  const openSettings = useStore((s) => s.openSettings)
  const activeFile = activeTab ? files.find((item) => item.id === activeTab) : null

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 20 20" fill="none">
            <path d="M6 3.5h7.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6z" stroke="currentColor" strokeWidth="1.4" />
            <path d="M6 3.5v13" stroke="var(--evidence)" strokeWidth="2.6" />
          </svg>
        </span>
        <span className="brand-name">Carrel</span>
      </div>

      <nav className="nav" aria-label="主导航">
        {ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={(view === 'course' ? 'courses' : view) === item.id ? 'page' : undefined}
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
          <span>检索</span>
          <kbd className="top-kbd">Ctrl+Shift+F</kbd>
        </button>
        {/* <<< integration:unified-content-index */}
        <button type="button" className="btn btn-ghost" onClick={() => openSettings()}>
          模型服务
        </button>
      </div>
    </header>
  )
}
