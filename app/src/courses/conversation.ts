import type { Session, WorkspaceState } from '../types'

interface ConversationState {
  workspace: WorkspaceState
  sessions: Session[]
  questionDrafts: Record<string, string>
}

export function sessionForFile ({ sessions, workspace, questionDrafts }: ConversationState, fileId: string) {
  let latest: Session | undefined
  let pending: Session | undefined
  for (const session of sessions) {
    if (session.archivedAt || !session.scopeFileIds.includes(fileId)) continue
    if (session.id === workspace.activeSessionId) return session.id
    if (questionDrafts[draftKey({ activeTab: fileId, activeSessionId: session.id })] &&
        (!pending || session.updatedAt > pending.updatedAt)) pending = session
    if (!latest || session.updatedAt > latest.updatedAt) latest = session
  }
  if (questionDrafts[draftKey({ activeTab: fileId, activeSessionId: null })]) return null
  return pending?.id ?? latest?.id ?? null
}

export function closeWorkspaceTab (state: ConversationState, id: string) {
  const { workspace } = state
  const tabs = workspace.tabs.filter((tab) => tab !== id)
  if (workspace.activeTab !== id) return { ...workspace, tabs }
  const activeTab = tabs.at(-1) ?? null
  const activeSessionId = activeTab ? sessionForFile(state, activeTab) : null
  return { ...workspace, tabs, activeTab, activeSessionId }
}

/** An unsent new session has no ID yet, but still belongs to one file. */
export function draftKey ({ activeTab, activeSessionId }: Pick<WorkspaceState, 'activeTab' | 'activeSessionId'>) {
  return JSON.stringify([activeTab, activeSessionId])
}

export function isSendShortcut (event: KeyboardEvent) {
  return event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229
}
