import { annotationQuestion } from './annotationQuestion'
import { useStore, textCache } from '../store'
import { currentDraft } from '../courses/questionDrafts'
import { cropBounds } from '../region/bounds'
import { effectivePdfRevision } from '../lib/office'
import type { Annotation, SelectionDraft } from '../shared/contracts/reader'
import type { Doubt } from './doubts'
import { isRenderableStatus, resolveAnnotation } from './annotationResolve'

export async function markDoubt (selection: SelectionDraft, wholePage = false) {
  const state = useStore.getState()
  try {
    const region = selection.kind === 'region'
    await state.annotationService.create({
      selection, doubt: 'open', wholePage, kind: region ? 'note' : 'highlight',
      style: { color: region ? '#966327' : '#e5a858', opacity: region ? 1 : 0.39 },
      body: region ? '第 ' + selection.selector.page + ' 页待理解' : undefined
    })
    state.notify('已加入疑问，可在课件底部或课程页回顾')
  } catch (error) {
    state.notify((error as Error).message || '添加疑问失败', 'error')
  }
}

export async function changeDoubt (annotation: Annotation, doubt: 'open' | 'resolved' | null) {
  const state = useStore.getState()
  try {
    await state.annotationService.update(annotation.id, { doubt })
    state.notify(doubt === 'resolved' ? '已解决，可在已解决列表重新打开' : doubt ? '已加入待解决疑问' : '已取消疑问，保留原标注')
  } catch (error) {
    state.notify((error as Error).message || '操作未完成', 'error')
  }
}

/** Opening a question never sends it or discards another draft. */
export async function openAnnotation ({ file, page, annotation }: Doubt, ask = false) {
  const initial = useStore.getState()
  if (file.missing) return initial.notify('原文件已移走，请先恢复文件', 'error')
  if (initial.view !== 'workspace' || initial.workspace.activeTab !== file.id) await initial.openFile(file.id)
  const state = useStore.getState()
  if (state.workspace.activeTab !== file.id) return
  if (ask && currentDraft(state.questionDrafts, state.workspace)?.text.trim()) {
    state.focusComposer()
    return state.notify('已保留批注和未发送的草稿，请先处理草稿，再从批注提问')
  }
  const anchor = state.anchors[annotation.anchorId]
  const selector = anchor?.accepted.selector
  const resolved = resolveAnnotation(annotation, {
    revision: effectivePdfRevision(file), resourceAvailable: true, pageCount: file.pageCount || 1,
    pageText: target => textCache.get(file.id)?.[target - 1],
    rotationFor: () => undefined, anchorFor: () => anchor
  })
  const target = resolved.page ?? page
  state.setPage(file.id, target)
  state.setReaderPanel('doc')
  if (!anchor || !selector || (file.kind !== 'md' && !isRenderableStatus(resolved.status))) {
    return state.notify('原标注已失效，请核对资料版本后重新标记', 'error')
  }
  if (selector.type === 'document-text') state.focusOn(file.id, target, selector.quote.exact)
  if (selector.type === 'document-region' && !annotation.wholePage) {
    const box = cropBounds(resolved.geometry ?? selector.geometry)
    if (box) state.focusOn(file.id, target, '', [box])
  }
  if (!ask) return
  const prepared = annotationQuestion(annotation, anchor, target)
  if (!prepared) return state.notify('无法读取这条批注的位置', 'error')
  const { selection, question } = prepared
  state.setContextScope(selection.pageContext ? 'page' : 'selection')
  state.setSelection({ ...selection, fileId: file.id, sessionId: state.workspace.activeSessionId })
  state.setQuestionDraft(question)
  state.focusComposer()
}
