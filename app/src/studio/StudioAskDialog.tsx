import { useEffect, useRef, useState } from 'react'
import DOMPurify from 'dompurify'
import { ActionDialog } from '../components/ActionDialog'
import { md } from '../lib/markdown'
import { useStore } from '../store'
import type { Note } from '../types'
import type { QuizChatMessage } from './types'

export interface StudioPrompt {
  questionText: string
  note?: Note
  quote?: string
}

/** A temporary conversation for sources that have no reader document. */
export function StudioAskDialog ({ prompt, canUseAI, onClose }: {
  prompt: StudioPrompt
  canUseAI: boolean
  onClose: () => void
}) {
  const { note, quote } = prompt
  const [text, setText] = useState(prompt.questionText)
  const [history, setHistory] = useState<QuizChatMessage[]>([])
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const request = useRef<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const current = useStore(s => note && s.notes.find(n => n.id === note.id))
  const changed = note && (current?.body !== note.body || current?.title !== note.title)
  const title = note?.title || '未命名笔记'
  const excerpt = note && (quote?.trim() || note.body.trim()).slice(0, 2400)
  const notice = changed ? '来源笔记已变化，请关闭后重新追问。'
    : !canUseAI ? '请先在「模型服务」配置可用模型。' : ''

  useEffect(() => () => {
    const id = request.current
    request.current = null
    if (id) useStore.getState().cancelStudioAI(id)
  }, [])
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [history])

  async function send () {
    if (request.current !== null || notice || !text.trim()) return
    const messages: QuizChatMessage[] = [...history, { role: 'user', content: text.trim() }]
    const system = '你是学习助手，请解答学生的问题。' + (excerpt
      ? `请优先参考以下笔记摘录，区分原文和补充说明。\n《${title}》\n${excerpt}`
      : '本次没有附带资料，请勿虚构出处。')
    const { reqId, promise } = useStore.getState().runStudioChat(system, messages)
    request.current = reqId
    setPending(true)
    setError('')
    try {
      const reply = (await promise).trim()
      if (request.current !== reqId) return
      if (!reply) throw new Error('没有收到回答，请重试。')
      setHistory([...messages, { role: 'assistant', content: reply }])
      setText('')
    } catch (err) {
      if (request.current === reqId) setError((err as Error).message)
    } finally {
      request.current = null
      setPending(false)
    }
  }

  return (
    <ActionDialog title="学习助手" action={pending ? '正在回答…' : '发送'} cancelLabel={pending ? '停止并关闭' : '关闭'}
      disabled={pending || !!notice || !text.trim()} onClose={onClose} onConfirm={() => void send()}>
      <div className="studio-ask">
        {note ? <details><summary>笔记摘录 · {title}</summary><p>{excerpt}</p></details> : <p>仅发送当前问题，不附带课件或笔记。</p>}
        {history.length > 0 && <div className="quiz-chat-list" ref={list} role="log">
          {history.map((m, i) => <div className={`quiz-chat-msg is-${m.role}`} key={i}>
            {m.role === 'user' ? m.content : (
              <div className="quiz-chat-body" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(md.render(m.content)) }} />
            )}
          </div>)}
        </div>}
        <div className="quiz-chat-composer">
          <textarea aria-label="追问内容" rows={4} data-dialog-input value={text} disabled={pending}
            placeholder="继续追问…" onChange={e => setText(e.target.value)} />
        </div>
        <p role="status">{notice || error || '本次对话仅在此窗口保留。'}</p>
      </div>
    </ActionDialog>
  )
}
