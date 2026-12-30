import { useStore } from '../store'
import type { Note } from '../types'

/** Unified links resolve through their anchor. Old notes carry the page and quote directly. */
export async function openNoteSource (note: Note, refId: string) {
  const state = useStore.getState()
  try {
    if (state.links[refId]) {
      await state.navigation.navigateToLink(refId)
      return
    }
    const ref = note.refs.find(item => item.id === refId)
    if (!ref) return state.notify('来源无法定位，摘录已保留', 'error')
    const file = state.files.find(item => item.id === ref.fileId)
    if (!file) return state.notify('来源已删除，摘录仍保留在正文中', 'error')
    await state.openFile(file.id)
    const current = useStore.getState()
    if (current.workspace.activeTab !== file.id || current.view !== 'workspace') return
    current.setPage(file.id, ref.page)
    current.focusOn(file.id, ref.page, ref.quote)
  } catch (error) {
    state.notify((error as Error).message || '无法打开来源', 'error')
  }
}
