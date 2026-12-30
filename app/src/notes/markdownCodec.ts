// Bidirectional lossless codec between standard Markdown (with csref:, KaTeX,
// GFM tables, task lists, note-asset: images) and TipTap/ProseMirror content.
// Kept pure (no browser DOM dependencies) so unit tests run directly under node.

import MarkdownIt from 'markdown-it'
import type { Node as EditorNode } from '@tiptap/pm/model'
import { parseIntelligentUiBlock } from '../lib/intelligentUi.ts'
import { cjkFriendlyEmphasis } from '../lib/markdownCjk.ts'

export interface ProseNode {
  type: string
  attrs?: Record<string, unknown>
  content?: ProseNode[]
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
  text?: string
}

function escapeAttr (value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

const mdParser = new MarkdownIt({ html: false, linkify: false, breaks: false })
mdParser.use(cjkFriendlyEmphasis)

// Parse `==highlight==` inline marks, tokenizing nested inline formatting.
mdParser.inline.ruler.before('emphasis', 'mark_highlight', (state, silent) => {
  const start = state.pos
  if (state.src.charCodeAt(start) !== 0x3d || state.src.charCodeAt(start + 1) !== 0x3d) return false
  const close = state.src.indexOf('==', start + 2)
  if (close === -1 || close === start + 2 || close >= state.posMax) return false
  if (silent) {
    state.pos = close + 2
    return true
  }
  const openToken = state.push('mark_open', 'mark', 1)
  openToken.markup = '=='
  const oldPosMax = state.posMax
  state.pos = start + 2
  state.posMax = close
  state.md.inline.tokenize(state)
  state.posMax = oldPosMax
  const closeToken = state.push('mark_close', 'mark', -1)
  closeToken.markup = '=='
  state.pos = close + 2
  return true
})

// Parse `[label](csref:id)` into atomic `<span data-csref="id" data-label="label"></span>`
mdParser.inline.ruler.before('link', 'csref_chip', (state, silent) => {
  const start = state.pos
  if (state.src.charCodeAt(start) !== 0x5b) return false
  const slice = state.src.slice(start)
  const match = slice.match(/^\[([^\]]+)\]\(csref:([^)\s]+)\)/)
  if (!match) return false
  if (silent) {
    state.pos = start + match[0].length
    return true
  }
  const token = state.push('csref_chip', '', 0)
  token.meta = { label: match[1], linkId: match[2] }
  state.pos = start + match[0].length
  return true
})

mdParser.renderer.rules.csref_chip = (tokens, idx) => {
  const { label, linkId } = tokens[idx].meta as { label: string; linkId: string }
  return `<span data-csref="${escapeAttr(linkId)}" data-label="${escapeAttr(label)}"></span>`
}

// Parse block math `$$...$$`
mdParser.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
  const pos = state.bMarks[startLine] + state.tShift[startLine]
  const max = state.eMarks[startLine]
  const line = state.src.slice(pos, max).trim()
  if (!line.startsWith('$$')) return false

  // Single-line `$$ formula $$`
  if (line.length > 4 && line.endsWith('$$')) {
    if (silent) return true
    const token = state.push('math_block', 'div', 0)
    token.content = line.slice(2, -2).trim()
    token.map = [startLine, startLine + 1]
    state.line = startLine + 1
    return true
  }

  let nextLine = startLine + 1
  let found = false
  while (nextLine < endLine) {
    const nPos = state.bMarks[nextLine] + state.tShift[nextLine]
    const nMax = state.eMarks[nextLine]
    if (state.src.slice(nPos, nMax).trim() === '$$') {
      found = true
      break
    }
    nextLine += 1
  }
  if (!found) return false
  if (silent) return true

  const lines: string[] = []
  for (let i = startLine + 1; i < nextLine; i++) {
    lines.push(state.src.slice(state.bMarks[i], state.eMarks[i]))
  }
  const token = state.push('math_block', 'div', 0)
  token.content = lines.join('\n').trim()
  token.map = [startLine, nextLine + 1]
  state.line = nextLine + 1
  return true
})

mdParser.renderer.rules.math_block = (tokens, idx) => {
  const latex = tokens[idx].content
  return `<div data-math-block="${escapeAttr(latex)}"></div>\n`
}

// Parse inline math `$...$` (ignores escaped \$ and space-padded currency like `$ 5`)
mdParser.inline.ruler.after('escape', 'math_inline', (state, silent) => {
  const start = state.pos
  if (state.src.charCodeAt(start) !== 0x24) return false
  if (state.src.charCodeAt(start + 1) === 0x24) return false
  if (start + 1 >= state.posMax || state.src[start + 1] === ' ') return false

  let end = start + 1
  while (end < state.posMax) {
    if (state.src.charCodeAt(end) === 0x5c) {
      end += 2
      continue
    }
    if (state.src.charCodeAt(end) === 0x24) break
    if (state.src.charCodeAt(end) === 0x0a) return false
    end += 1
  }
  if (end >= state.posMax || end === start + 1 || state.src[end - 1] === ' ') return false
  if (silent) {
    state.pos = end + 1
    return true
  }

  const token = state.push('math_inline', 'span', 0)
  token.content = state.src.slice(start + 1, end)
  state.pos = end + 1
  return true
})

mdParser.renderer.rules.math_inline = (tokens, idx) => {
  return `<span data-math-inline="${escapeAttr(tokens[idx].content)}"></span>`
}

const defaultFence = mdParser.renderer.rules.fence ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
const defaultCodeBlock = mdParser.renderer.rules.code_block ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

type RenderRule = NonNullable<typeof mdParser.renderer.rules.fence>

// Strip markdown-it's single structural trailing newline so TipTap's
// preserveWhitespace: 'full' keeps code block line counts exact on reload.
function renderCodeWithoutStructuralNewline (
  rule: RenderRule,
  tokens: Parameters<RenderRule>[0],
  idx: number,
  options: Parameters<RenderRule>[2],
  env: Parameters<RenderRule>[3],
  self: Parameters<RenderRule>[4]
): string {
  const token = tokens[idx]
  const original = token.content
  token.content = original.replace(/\r?\n$/, '')
  try {
    return rule(tokens, idx, options, env, self)
  } finally {
    token.content = original
  }
}

mdParser.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx]
  const lang = token.info.trim().split(/\s+/)[0] ?? ''
  if (/^(?:carrel-ui|ui)$/i.test(lang)) {
    const spec = parseIntelligentUiBlock(token.content)
    if (spec && spec.type !== 'prompt-form') {
      return `<div data-carrel-ui="${escapeAttr(JSON.stringify(spec))}"></div>\n`
    }
  }
  return renderCodeWithoutStructuralNewline(defaultFence, tokens, idx, options, env, self)
}

mdParser.renderer.rules.code_block = (tokens, idx, options, env, self) =>
  renderCodeWithoutStructuralNewline(defaultCodeBlock, tokens, idx, options, env, self)

// Convert markdown-it `- [ ]` / `- [x]` list items into TipTap taskList HTML structure
function transformTaskListsHtml (html: string): string {
  // Replace <ul> blocks whose <li> entries begin with [ ] or [x]
  return html.replace(/<ul>([\s\S]*?)<\/ul>/g, (full, inner: string) => {
    if (!/<li>\s*(?:<p>)?\[[ xX]\]\s/.test(inner)) return full
    const converted = inner.replace(
      /<li>(\s*(?:<p>)?)\[([ xX])\]\s+/g,
      (_m, prefix: string, mark: string) => {
        const checked = mark.toLowerCase() === 'x' ? 'true' : 'false'
        return `<li data-type="taskItem" data-checked="${checked}">${prefix}`
      }
    )
    return `<ul data-type="taskList">${converted}</ul>`
  })
}

/** Map a saved Markdown offset to the top-level rendered block, even for repeating text. */
export function editorBlockIndex (markdown: string, offset: number): number {
  const line = markdown.slice(0, offset).split('\n').length - 1
  const blocks = mdParser.parse(markdown, {}).filter(token => token.level === 0 && token.map)
  return blocks.findIndex(token => token.map && token.map[1] > line)
}

/** A block image parsed from <p><img …></p> can leave an empty paragraph
 * in ProseMirror. Such paragraphs have no corresponding Markdown block. */
export function editorBlockPosition (doc: EditorNode, markdown: string, offset: number): number | undefined {
  let remaining = editorBlockIndex(markdown, offset)
  let position = 0
  for (let i = 0; remaining >= 0 && i < doc.childCount; i++) {
    const node = doc.child(i)
    if (node.type.name !== 'paragraph' || node.content.size > 0) {
      if (remaining === 0) return position
      remaining--
    }
    position += node.nodeSize
  }
}

export function markdownToEditorHtml (markdown: string): string {
  if (!markdown || !markdown.trim()) return '<p></p>'
  const rendered = mdParser.render(markdown)
  return transformTaskListsHtml(rendered)
}

// Normal prose should use the editor's native paste (including rich clipboard
// content). Intercept recognizable Markdown only, never text inside a code block.
export function looksLikeMarkdown (text: string): boolean {
  return /^ {0,3}(?:#{1,6}\s|[-+*>]\s|\d+\.\s|`{3}|~{3}|\$\$|\|?\s*:?-{3,}:?\s*\|)/m.test(text) ||
    /\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\n]+\)|\$[^\s$\n][^$\n]*\$|`[^`\n]+`/.test(text)
}

// ─── ProseMirror JSON -> Standard Markdown ─────────────────────────────────

function serializeImage (node: ProseNode): string {
  const title = String(node.attrs?.title ?? '')
  const link = /^csref:[\w.-]+$/.test(title) ? ' "' + title + '"' : ''
  return '![' + (node.attrs?.alt ?? '') + '](' + (node.attrs?.src ?? '') + link + ')'
}

const WRAP_MARKS = [
  { type: 'highlight', delim: '==' },
  { type: 'strike', delim: '~~' },
  { type: 'bold', delim: '**' },
  { type: 'italic', delim: '*' }
] as const

function wrapMark (text: string, delim: string): string {
  const match = text.match(/^(\s*)([\s\S]*?)(\s*)$/)
  if (!match || !match[2]) return text
  return `${match[1]}${delim}${match[2]}${delim}${match[3]}`
}

function hasMark (node: ProseNode, type: string): boolean {
  return Boolean(node.marks?.some((m) => m.type === type))
}

function linkHref (node: ProseNode): string | undefined {
  const mark = node.marks?.find((m) => m.type === 'link')
  return mark?.attrs?.href ? String(mark.attrs.href) : undefined
}

function serializeInlineLeaf (node: ProseNode): string {
  if (node.type === 'hardBreak') return '  \n'
  if (node.type === 'csref') {
    const linkId = String(node.attrs?.linkId ?? '')
    const label = String(node.attrs?.label ?? '来源')
    return `[${label}](csref:${linkId})`
  }
  if (node.type === 'mathInline') {
    const latex = String(node.attrs?.latex ?? '').trim()
    return latex ? `$${latex}$` : ''
  }
  if (node.type === 'image') {
    return serializeImage(node)
  }
  if (node.type !== 'text') return ''
  const text = node.text ?? ''
  if (!hasMark(node, 'code')) return text
  const ticks = text.includes('`') ? '``' : '`'
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : ''
  return `${ticks}${pad}${text}${pad}${ticks}`
}

function serializeWrapLayer (nodes: ProseNode[], layerIdx: number): string {
  if (layerIdx >= WRAP_MARKS.length) {
    return nodes.map(serializeInlineLeaf).join('')
  }
  const { type, delim } = WRAP_MARKS[layerIdx]
  let out = ''
  let i = 0
  while (i < nodes.length) {
    const active = nodes[i].type === 'text' && hasMark(nodes[i], type)
    let j = i + 1
    while (j < nodes.length && (nodes[j].type === 'text' && hasMark(nodes[j], type)) === active) {
      j++
    }
    const chunk = serializeWrapLayer(nodes.slice(i, j), layerIdx + 1)
    out += active ? wrapMark(chunk, delim) : chunk
    i = j
  }
  return out
}

function serializeInline (nodes: ProseNode[] = []): string {
  let out = ''
  let i = 0
  while (i < nodes.length) {
    const href = linkHref(nodes[i])
    let j = i + 1
    while (j < nodes.length && linkHref(nodes[j]) === href) {
      j++
    }
    const chunk = serializeWrapLayer(nodes.slice(i, j), 0)
    out += href ? `[${chunk}](${href})` : chunk
    i = j
  }
  return out
}

function serializeTable (node: ProseNode): string {
  const rows = node.content ?? []
  if (rows.length === 0) return ''
  const matrix = rows.map((row) =>
    (row.content ?? []).map((cell) => {
      const parts = (cell.content ?? []).map((p) => serializeInline(p.content)).filter(Boolean)
      return parts.join('<br>').replace(/\|/g, '\\|').trim()
    })
  )
  const colCount = Math.max(...matrix.map((r) => r.length), 1)
  const padRow = (r: string[]) => {
    const out = r.slice()
    while (out.length < colCount) out.push('')
    return `| ${out.join(' | ')} |`
  }
  const head = padRow(matrix[0])
  const sep = `| ${Array(colCount).fill('---').join(' | ')} |`
  const body = matrix.slice(1).map(padRow)
  return [head, sep, ...body].join('\n')
}

function serializeBlock (node: ProseNode, indent = ''): string {
  switch (node.type) {
    case 'paragraph': {
      const line = serializeInline(node.content)
      return indent ? `${indent}${line}` : line
    }
    case 'heading': {
      const level = Math.max(1, Math.min(6, Number(node.attrs?.level ?? 2)))
      return `${'#'.repeat(level)} ${serializeInline(node.content)}`
    }
    case 'blockquote': {
      const inner = serializeBlocks(node.content ?? [])
      return inner
        .split('\n')
        .map((line) => (line.trim() ? `> ${line}` : '>'))
        .join('\n')
    }
    case 'codeBlock': {
      const lang = String(node.attrs?.language ?? '').trim()
      const code = (node.content ?? []).map((n) => n.text ?? '').join('').replace(/\r\n?/g, '\n')
      const runs = code.match(/`+/g) ?? []
      const fence = '`'.repeat(Math.max(3, ...runs.map((r) => r.length + 1)))
      return code ? `${fence}${lang}\n${code}\n${fence}` : `${fence}${lang}\n${fence}`
    }
    case 'mathBlock': {
      const latex = String(node.attrs?.latex ?? '').trim()
      return `$$\n${latex}\n$$`
    }
    case 'carrelUi': {
      const raw = String(node.attrs?.raw ?? '').trim()
      return raw ? `\`\`\`carrel-ui\n${raw}\n\`\`\`` : ''
    }
    case 'image': {
      return serializeImage(node)
    }
    case 'horizontalRule':
      return '---'
    case 'table':
      return serializeTable(node)
    case 'bulletList':
      return (node.content ?? [])
        .map((item) => serializeListItem(item, '- ', indent))
        .join('\n')
    case 'orderedList': {
      const start = Number(node.attrs?.start ?? 1)
      return (node.content ?? [])
        .map((item, idx) => serializeListItem(item, `${start + idx}. `, indent))
        .join('\n')
    }
    case 'taskList':
      return (node.content ?? [])
        .map((item) => {
          const checked = Boolean(item.attrs?.checked)
          return serializeListItem(item, checked ? '- [x] ' : '- [ ] ', indent)
        })
        .join('\n')
    default:
      if (node.content) return serializeBlocks(node.content)
      return ''
  }
}

function serializeListItem (item: ProseNode, marker: string, indent: string): string {
  const children = item.content ?? []
  if (children.length === 0) return `${indent}${marker}`
  const pad = ' '.repeat(marker.length)
  return children
    .map((child, idx) => {
      if (child.type === 'bulletList' || child.type === 'orderedList' || child.type === 'taskList') {
        return serializeBlock(child, indent + pad)
      }
      const text = serializeBlock(child)
      if (idx === 0) return `${indent}${marker}${text}`
      return text
        .split('\n')
        .map((line) => `${indent}${pad}${line}`)
        .join('\n')
    })
    .join('\n')
}

function serializeBlocks (nodes: ProseNode[]): string {
  const parts: string[] = []
  for (const node of nodes) {
    parts.push(serializeBlock(node))
  }
  // Drop trailing empty placeholder paragraphs while keeping intentional structure
  while (parts.length > 0 && parts[parts.length - 1] === '') {
    parts.pop()
  }
  return parts.join('\n\n')
}

export function docToMarkdown (doc: ProseNode): string {
  if (!doc || !doc.content) return ''
  return serializeBlocks(doc.content)
}

/** Map a top-level ProseMirror block index back to its character offset in the serialized Markdown. */
export function editorSelectionToMarkdownOffset (
  docJson: ProseNode,
  topIndex: number,
  markdown: string
): number {
  const children = docJson.content ?? []
  if (!children.length || !markdown) return 0
  const clamped = Math.max(0, Math.min(topIndex, children.length - 1))
  const prefix = docToMarkdown({ type: 'doc', content: children.slice(0, clamped + 1) })
  return Math.min(prefix.length, markdown.length)
}
