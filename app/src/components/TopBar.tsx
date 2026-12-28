import { useStore, type View } from '../store'
import {
  IconCourses,
  IconHome,
  IconLibrary,
  IconNotes,
  IconSearch,
  IconSliders,
  IconWorkspace
} from './Icons'
import { History } from '../navigation/History'
import { displayFileName } from '../lib/format'
// >>> integration:unified-content-index
import { useIndexUi } from '../index/uiState'
// <<< integration:unified-content-index

const ITEMS = [
  { id: 'home', label: '首页', Icon: IconHome },
  { id: 'courses', label: '课程', Icon: IconCourses },
  { id: 'library', label: '资料', Icon: IconLibrary },
  { id: 'notes', label: '笔记', Icon: IconNotes }
] as const

export function TopBar ({ view }: { view: View }) {
  const courseId = useStore(s => s.courseId)
  const origin = useStore(s => s.unfiledOrigin)
  const current = view === 'workspace' ? null : view === 'course' ? (courseId ? 'courses' : origin) : view
  const files = useStore((s) => s.files)
  const activeTab = useStore((s) => s.workspace.activeTab)
  const setView = useStore((s) => s.setView)
  const openSettings = useStore((s) => s.openSettings)
  const activeFile = activeTab ? files.find((item) => item.id === activeTab) : null

  return (
    <aside className="topbar app-rail" aria-label="主导航栏">
      <div className="topbar-start">
        <button
          type="button"
          className="brand"
          aria-label="Carrel，返回首页"
          title="Carrel · 返回首页"
          onClick={() => setView('home')}
        >
          <img src="icons/carrel-emblem.png" className="brand-emblem" alt="" />
        </button>
      </div>

      <div className="rail-history">
        <History />
      </div>

      <nav className="nav" aria-label="主导航">
        {ITEMS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className="rail-btn"
            aria-current={current === id ? 'page' : undefined}
            title={label}
            onClick={() => setView(id)}
          >
            <Icon size={18} />
            <span className="rail-label">{label}</span>
          </button>
        ))}
      </nav>

      {activeFile && view !== 'workspace' ? (
        <div className="rail-divider-group">
          <button
            type="button"
            className="rail-btn topbar-resume"
            title={`回到学习空间：${displayFileName(activeFile.name)}`}
            aria-label={`返回学习空间：${displayFileName(activeFile.name)}`}
            onClick={() => setView('workspace')}
          >
            <span className="topbar-resume-dot" aria-hidden="true" />
            <IconWorkspace size={17} />
            <span className="rail-label">空间</span>
          </button>
        </div>
      ) : view === 'workspace' ? (
        <div className="rail-divider-group">
          <button
            type="button"
            className="rail-btn rail-workspace-active"
            aria-current="page"
            title={activeFile ? `当前学习空间：${displayFileName(activeFile.name)}` : '当前处于学习空间'}
            onClick={() => setView('workspace')}
          >
            <IconWorkspace size={17} />
            <span className="rail-label">空间</span>
          </button>
        </div>
      ) : null}

      <div className="top-actions">
        {/* >>> integration:unified-content-index */}
        <button
          type="button"
          className="rail-btn topbar-search-btn"
          title="统一内容检索（Ctrl/Cmd + Shift + F）"
          aria-label="统一内容检索"
          onClick={() => useIndexUi.getState().openSearch()}
        >
          <IconSearch size={17} />
          <span className="rail-label">检索</span>
        </button>
        {/* <<< integration:unified-content-index */}
        <button
          type="button"
          className="rail-btn rail-settings-btn"
          title="模型服务与设置"
          aria-label="模型服务"
          onClick={() => openSettings()}
        >
          <IconSliders size={17} />
          <span className="rail-label">模型</span>
        </button>
      </div>
    </aside>
  )
}
