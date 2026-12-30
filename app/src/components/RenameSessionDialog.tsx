import { useState } from 'react'
import { SESSION_TITLE_MAX_LENGTH, normalizeSessionTitle } from '../courses/sessionTitle'
import { useStore } from '../store'
import type { Session } from '../types'
import { ActionDialog } from './ActionDialog'

export function RenameSessionDialog ({ session, onClose }: {
  session: Session
  onClose: () => void
}) {
  const [draft, setDraft] = useState(session.title)
  const renameSession = useStore((s) => s.renameSession)
  const notify = useStore((s) => s.notify)
  const normalized = normalizeSessionTitle(draft)
  const unchanged = !normalized || normalized === session.title

  return (
    <ActionDialog
      title="重命名会话"
      action="保存"
      disabled={unchanged}
      onClose={onClose}
      onConfirm={() => {
        if (unchanged) return
        renameSession(session.id, normalized)
        onClose()
        notify('已重命名会话')
      }}
    >
      <label className="field">
        <span>会话名称</span>
        <input
          data-dialog-input
          type="text"
          maxLength={SESSION_TITLE_MAX_LENGTH}
          value={draft}
          placeholder="输入会话名称"
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
    </ActionDialog>
  )
}
