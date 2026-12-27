// Visit the original ancestors even when both endpoints fall inside a single
// text node. cloneContents() alone loses the enclosing heading, code or marks.
export function selectedAnswerMarkdown (root: HTMLElement, range: Range): string {
  if (range.collapsed || !root.contains(range.commonAncestorContainer)) return ''

  function selectedText (node: Node): string {
    const from = node === range.startContainer ? range.startOffset : 0
    const to = node === range.endContainer ? range.endOffset : undefined
    return (node.textContent ?? '').slice(from, to)
  }

  function table (element: HTMLTableElement) {
    const rows = Array.from(element.rows, row => Array.from(row.cells, cell =>
      visit(cell).trim().replace(/\|/g, '\\|').replace(/\n+/g, ' ')
    ))
    if (!rows.length || !rows.some(cells => cells.some(Boolean))) return ''
    // Blank unselected header cells rather than copying unrelated header text.
    const line = (cells: string[]) => '| ' + cells.join(' | ') + ' |'
    return [
      line(rows[0]), line(rows[0].map(() => '---')),
      ...rows.slice(1).filter(cells => cells.some(Boolean)).map(line)
    ].join('\n') + '\n\n'
  }

  function list (element: HTMLElement) {
    const start = Number(element.getAttribute('start') ?? 1)
    const items = Array.from(element.children, (item, i) => {
      const body = visit(item).trim()
      if (!body) return ''
      const prefix = element.tagName === 'OL' ? (start + i) + '. ' : '- '
      return prefix + body.replace(/\n/g, '\n' + ' '.repeat(prefix.length))
    }).filter(Boolean)
    return items.length ? '\n' + items.join('\n') + '\n\n' : ''
  }

  function visit (node: Node, literal = false): string {
    if (!range.intersectsNode(node)) return ''
    if (node.nodeType === Node.TEXT_NODE) {
      const text = selectedText(node)
      if (literal) return text
      // Markdown-it inserts whitespace between block tags and after hard breaks.
      if (!text.trim() && text.includes('\n')) return ''
      return text.replace(/^[\n]+/, '').replace(/[\\*_\[\]~\x60]/g, '\\$&')
    }
    if (!(node instanceof HTMLElement)) return ''
    const tag = node.tagName
    if (tag === 'BUTTON') return node.classList.contains('cite') ? node.dataset.marker ?? '' : ''
    if (node.classList.contains('learn-math') && node.dataset.latex) return '$$\n' + node.dataset.latex + '\n$$\n\n'
    if (tag === 'BR') return '  \n'
    if (tag === 'HR') return '---\n\n'
    if (tag === 'EQ' || tag === 'EQN') {
      const latex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent
        ?? node.querySelector('.katex-error')?.textContent
      if (!latex) return ''
      return tag === 'EQ' ? '$' + latex.trim() + '$' : '$$\n' + latex.trim() + '\n$$\n\n'
    }
    if (node instanceof HTMLTableElement) return table(node)
    if (tag === 'OL' || tag === 'UL') return list(node)
    const body = Array.from(node.childNodes, child => visit(child, literal || tag === 'CODE')).join('')
    if (literal || !body) return body
    if (tag === 'CODE') {
      const block = node.parentElement?.tagName === 'PRE'
      const length = Math.max(block ? 3 : 1, ...Array.from(body.matchAll(/\x60+/g), m => m[0].length + 1))
      const fence = String.fromCharCode(96).repeat(length)
      if (block) {
        const lang = node.className.match(/(?:^|\s)language-([\w#+.-]+)/)?.[1] ?? ''
        return fence + lang + '\n' + body.replace(/\n$/, '') + '\n' + fence + '\n\n'
      }
      const pad = /^[\x60 ]|[\x60 ]$/.test(body) ? ' ' : ''
      return fence + pad + body + pad + fence
    }
    if (!body.trim()) return body
    if (/^H[1-6]$/.test(tag)) return '#'.repeat(Number(tag[1])) + ' ' + body.trim() + '\n\n'
    if (tag === 'P') return body.trim() + '\n\n'
    if (tag === 'BLOCKQUOTE') return body.trim().split('\n').map(line => '> ' + line).join('\n') + '\n\n'
    if (tag === 'A') {
      const href = node.getAttribute('href') ?? ''
      if (/^https?:\/\//i.test(href)) return '[' + body + '](<' + href + '>)'
    }
    const mark = tag === 'STRONG' ? '**' : tag === 'EM' ? '*' : tag === 'S' ? '~~' : ''
    return mark ? body.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1' + mark + '$2' + mark + '$3') : body
  }
  return visit(root).trim()
}
