import { locateQuote } from './verify.ts'

// Keep user text on one line, outside Markdown links and answer-local citation markers.
function display (value: string) {
  return value.replace(/\s+/g, ' ').replace(/([\\`*_\[\]<>$])/g, '\\$1')
}

export function demoAnswer ({ fileName, page, pageText, selectedText, question, docKey = 'D1' }: {
  fileName: string
  page: number
  pageText: string
  selectedText?: string
  question: string
  docKey?: string
}): string {
  const header = '（演示模式 · 本地模板，仅展示摘录和来源核对，资料未外发。）'
  const selected = selectedText?.trim()
  const source = `《${display(fileName)}》第 ${page} 页`
  const raw = pageText.trim()
  if (!raw) return [header, '', `${source}没有可提取的文字，无法核验原文。请换一页或打开含文字的资料。`].join('\n')

  const line = raw.split(/\r?\n/).map(s => s.trim()).find(s => s.length >= 12) ?? raw
  const focus = (selected || line).replace(/\s+/g, ' ')
  const quote = focus.slice(0, 240).trim()
  const hit = locateQuote(quote, [pageText])
  const unique = hit && !hit.ambiguous
  const excerpt = display(quote) + (quote.length < focus.length ? '…' : '')
  const lines = [
    header, '',
    `**问题**　${display(question.slice(0, 80))}${question.length > 80 ? '…' : ''}`, '',
    `**${selected ? '选中内容' : '本页摘录'}**　${excerpt}${unique ? ' [[c1]]' : ''}`, '',
    `来源 · ${source}`
  ]
  if (!unique) {
    lines.push('', hit ? '这段文字在本页多次出现，仅确认所在页。' : '无法在本页核实这段文字，请核对原文或重新选择更完整的句子。')
  } else {
    lines.push('', '试着用自己的话复述这段内容，再点击引用核对原文。', '',
      `@cite c1 ${docKey}:p${page} | 「${quote}」`)
  }
  return lines.join('\n')
}
