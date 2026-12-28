import type { ChatMessage } from '../types'
import { cardPolicy } from './cardPolicy.ts'
import { flattenMessageUiToMarkdown } from './intelligentUi.ts'

const interrupted = (message: ChatMessage) =>
  message.role === 'assistant' && message.status === 'streaming'

// A persisted message can survive a restart, but its request cannot. Repair
// only the loaded snapshot, never a request that is still running in memory.
export function recoverInterruptedAnswers (messages: ChatMessage[]): ChatMessage[] {
  if (!messages.some(interrupted)) return messages
  const questions = new Map(messages.filter(m => m.role === 'user').map(m => [m.id, m.content]))
  return messages.map((message): ChatMessage => {
    if (!interrupted(message)) return message
    const question = message.questionMessageId && questions.get(message.questionMessageId)
    const policy = cardPolicy(question ?? '', !message.smartUiDisabled)
    return {
      ...message,
      status: 'error',
      error: '上次退出时生成已中断。',
      content: flattenMessageUiToMarkdown(message.content, message.cardProgress, policy),
      toolTrace: message.toolTrace?.map(step => step.status === 'running'
        ? { ...step, status: 'error', summary: '查阅已中断' }
        : step)
    }
  })
}
