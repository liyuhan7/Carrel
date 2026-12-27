import { useState } from 'react'
import { useStore } from '../store'
import { uid } from '../lib/format'
import { useNoteUi } from './ui'
import { reflectionMarkdown } from './recall'

// As with question drafts, keep unsubmitted thoughts across temporary switches
// without adding them to the note body or including them in AI context.
const drafts = new Map<string, string>()

export function ReflectionForm ({ noteId, close }: { noteId: string; close: () => void }) {
  const [text, setText] = useState(() => drafts.get(noteId) ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    const contentMarkdown = reflectionMarkdown(text)
    if (saving || !contentMarkdown) return
    const operationId = uid()
    setSaving(true)
    try {
      const result = await useStore.getState().insertCapture({
        targetNoteId: noteId,
        placement: { kind: 'append' },
        contentMarkdown,
        operationId
      })
      drafts.delete(noteId)
      const ui = useNoteUi.getState()
      ui.flashInsert(noteId, result.insertedBlockId, result.insertedRange.from, result.insertedRange.to)
      ui.setFeedback({ noteId, blockId: result.insertedBlockId, operationId, label: '已将我的理解写入文末', at: Date.now() })
      close()
    } catch (err) {
      setError((err as Error).message || '未能写入，请重试')
    } finally {
      setSaving(false)
    }
  }
  return (
    <form className="note-reflection" onSubmit={event => { event.preventDefault(); void save() }}>
      <textarea autoFocus rows={3} aria-label="我的理解" placeholder="用自己的话解释这个概念，或举一个反例…" value={text}
        disabled={saving} onChange={event => {
          const value = event.currentTarget.value
          setText(value)
          if (value) drafts.set(noteId, value)
          else drafts.delete(noteId)
        }}
        onKeyDown={event => {
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void save()
          }
        }}
      />
      {error && <span role="alert">{error}</span>}
      <div className="form-row">
        <button type="button" className="link" onClick={close}>收起</button>
        <button type="submit" className="btn btn-primary btn-small" disabled={saving || !text.trim()}>写入文末</button>
      </div>
    </form>
  )
}
