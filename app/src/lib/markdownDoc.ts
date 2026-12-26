// Full-featured Markdown renderer for course documents:
// KaTeX math, highlight.js syntax highlighting, task lists, heading TOC extraction,
// local relative image tagging, and DOMPurify sanitization.
import MarkdownIt from 'markdown-it'
import texmath from 'markdown-it-texmath'
import taskLists from 'markdown-it-task-lists'
import katex from 'katex'
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import java from 'highlight.js/lib/languages/java'
import sql from 'highlight.js/lib/languages/sql'
import bash from 'highlight.js/lib/languages/bash'
import json from 'highlight.js/lib/languages/json'
import xml from 'highlight.js/lib/languages/xml'
import css from 'highlight.js/lib/languages/css'
import go from 'highlight.js/lib/languages/go'
import rust from 'highlight.js/lib/languages/rust'
import yaml from 'highlight.js/lib/languages/yaml'
import markdownLang from 'highlight.js/lib/languages/markdown'
import DOMPurify from 'dompurify'

hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('js', javascript)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('ts', typescript)
hljs.registerLanguage('python', python)
hljs.registerLanguage('py', python)
hljs.registerLanguage('c', c)
hljs.registerLanguage('cpp', cpp)
hljs.registerLanguage('c++', cpp)
hljs.registerLanguage('java', java)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('sh', bash)
hljs.registerLanguage('shell', bash)
hljs.registerLanguage('json', json)
hljs.registerLanguage('html', xml)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('css', css)
hljs.registerLanguage('go', go)
hljs.registerLanguage('rust', rust)
hljs.registerLanguage('rs', rust)
hljs.registerLanguage('yaml', yaml)
hljs.registerLanguage('yml', yaml)
hljs.registerLanguage('markdown', markdownLang)
hljs.registerLanguage('md', markdownLang)

export interface HeadingItem {
  id: string
  level: number
  text: string
}

export interface RenderedMarkdownDoc {
  html: string
  headings: HeadingItem[]
}

const TRANSPARENT_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

function isRelativeAssetPath (src: string): boolean {
  const trimmed = src.trim()
  return !!trimmed && !/^(?:[a-z][a-z\d+.-]*:|[/\\#])/i.test(trimmed)
}

// Only document markup may appear in raw HTML. Styles and classes needed by
// KaTeX and highlighting are generated later, never inherited from the file.
const documentTags = [
  'p', 'div', 'span', 'br', 'hr', 'a', 'img', 'b', 'strong', 'em', 'i', 's', 'del', 'ins', 'u',
  'sub', 'sup', 'small', 'mark', 'code', 'pre', 'kbd', 'blockquote', 'details', 'summary',
  'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'
]

function cleanDocumentHtml (source: string, inline: boolean): string {
  // markdown-it splits an inline pair into two tokens around its Markdown content.
  const closing = inline && source.match(/^<\/([a-z0-9]+)\s*>$/i)
  if (closing) return documentTags.includes(closing[1].toLowerCase()) ? source : ''

  const body = DOMPurify.sanitize(source, {
    RETURN_DOM: true,
    ALLOWED_TAGS: documentTags,
    ALLOWED_ATTR: ['alt', 'align', 'src', 'width', 'height', 'href', 'title', 'colspan', 'rowspan', 'open'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false
  })
  for (const img of body.querySelectorAll('img')) {
    const src = img.getAttribute('src')?.trim() || ''
    if (isRelativeAssetPath(src)) {
      img.dataset.localSrc = src
      img.src = TRANSPARENT_PIXEL
    } else {
      img.replaceWith(img.alt || '图片不可用')
    }
  }
  for (const link of body.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const href = link.getAttribute('href') || ''
    if (/^https?:\/\//i.test(href)) {
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
    } else if (!href.startsWith('#') && !isRelativeAssetPath(href)) {
      link.removeAttribute('href')
    }
  }
  // DOM serialization closes an isolated opening tag. Its real end comes later.
  return inline ? body.innerHTML.replace(/<\/[a-z0-9]+>$/i, '') : body.innerHTML
}

function slugifyHeading (text: string, seen: Map<string, number>): string {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-') || 'section'
  const count = seen.get(base) ?? 0
  seen.set(base, count + 1)
  return count === 0 ? `md-h-${base}` : `md-h-${base}-${count}`
}

export function markdownHeadingId (href: string, headings: HeadingItem[]): string | undefined {
  if (!href.startsWith('#') || href.length === 1) return
  try {
    const fragment = decodeURIComponent(href.slice(1))
    const normalized = slugifyHeading(fragment, new Map())
    return headings.find(({ id }) => id === fragment)?.id ??
      headings.find(({ id }) => id === normalized || id === 'note-' + normalized)?.id
  } catch {
    return undefined
  }
}

interface RenderEnv {
  headings: HeadingItem[]
  seen: Map<string, number>
  note?: boolean
}

const docMd: MarkdownIt = new MarkdownIt({
  html: typeof window !== 'undefined' && DOMPurify.isSupported,
  linkify: true,
  breaks: true,
  highlight: (str: string, lang: string): string => {
    const normalized = lang.trim().toLowerCase()
    if (normalized && hljs.getLanguage(normalized)) {
      try {
        return `<pre class="hljs"><code>${hljs.highlight(str, { language: normalized, ignoreIllegals: true }).value}</code></pre>`
      } catch {
        // Fall through to plain escaped block.
      }
    }
    return `<pre class="hljs"><code>${docMd.utils.escapeHtml(str)}</code></pre>`
  }
})

docMd.use(texmath, {
  engine: katex,
  delimiters: 'dollars',
  katexOptions: { throwOnError: false, strict: false }
})
docMd.use(taskLists, { enabled: false })

// Keep note-only highlighting out of code, equations, and ordinary course documents.
docMd.inline.ruler.before('emphasis', 'note_mark', (state, silent) => {
  if (!state.env?.note || !state.src.startsWith('==', state.pos)) return false
  const end = state.src.indexOf('==', state.pos + 2)
  if (end <= state.pos + 2 || end >= state.posMax) return false
  if (!silent) {
    state.push('mark_open', 'mark', 1)
    state.push('text', '', 0).content = state.src.slice(state.pos + 2, end)
    state.push('mark_close', 'mark', -1)
  }
  state.pos = end + 2
  return true
})

// Filter author HTML before the task-list plugin creates its disabled checkboxes.
docMd.core.ruler.before('github-task-lists', 'document-html', (state) => {
  if (!state.md.options.html) return
  for (const token of state.tokens) {
    if (token.type === 'html_block') token.content = cleanDocumentHtml(token.content, false)
    for (const child of token.children ?? []) {
      if (child.type === 'html_inline') child.content = cleanDocumentHtml(child.content, true)
    }
  }
})

const defaultHeadingOpen =
  docMd.renderer.rules.heading_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

docMd.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
  const renderEnv = env as RenderEnv | undefined
  const inline = tokens[idx + 1]
  const text = inline?.type === 'inline' ? inline.content.trim() : ''
  const level = Number(tokens[idx].tag.slice(1)) || 1
  if (renderEnv && text) {
    const id = (renderEnv.note ? 'note-' : '') + slugifyHeading(text, renderEnv.seen)
    tokens[idx].attrSet('id', id)
    renderEnv.headings.push({ id, level, text })
  }
  return defaultHeadingOpen(tokens, idx, options, env, self)
}

const defaultImageRule =
  docMd.renderer.rules.image ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

docMd.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx]
  const src = token.attrGet('src') ?? ''
  if (env?.note && !/^note-asset:[\w.-]+$/.test(src) && !/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(src)) {
    return `<span class="note-image-unavailable">${docMd.utils.escapeHtml(token.content || '图片')}（未加载外部图片）</span>`
  }
  if ((env?.note && src.startsWith('note-asset:')) || isRelativeAssetPath(src)) {
    token.attrSet('data-local-src', src)
    token.attrSet('src', TRANSPARENT_PIXEL)
  }
  const ref = env?.note && /^note-asset:/.test(src) && token.attrGet('title')?.match(/^csref:([\w.-]+)$/)?.[1]
  if (ref) token.attrSet('title', '回到课件框选位置')
  const html = defaultImageRule(tokens, idx, options, env, self)
  return ref ? '<a class="region-image-link" data-ref="' + ref + '" href="#">' + html + '</a>' : html
}

const defaultLinkOpen =
  docMd.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

docMd.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const href = tokens[idx].attrGet('href') ?? ''
  if (env?.note && href.startsWith('csref:')) {
    tokens[idx].attrSet('data-ref', href.slice(6))
    tokens[idx].attrSet('class', 'ref-link')
    tokens[idx].attrSet('href', '#')
  }
  if (/^https?:/i.test(href)) {
    tokens[idx].attrSet('target', '_blank')
    tokens[idx].attrSet('rel', 'noreferrer')
  }
  return defaultLinkOpen(tokens, idx, options, env, self)
}

const defaultTableOpen =
  docMd.renderer.rules.table_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

const defaultTableClose =
  docMd.renderer.rules.table_close ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

docMd.renderer.rules.table_open = (tokens, idx, options, env, self) =>
  `<div class="md-table-wrap">${defaultTableOpen(tokens, idx, options, env, self)}`

docMd.renderer.rules.table_close = (tokens, idx, options, env, self) =>
  `${defaultTableClose(tokens, idx, options, env, self)}</div>`

// Keep thumbnail work bounded even when a library file contains long code
// blocks or thousands of lines. Prefer complete lines at the cutoff.
export function renderMarkdownOpening (raw: string): string {
  const start = raw.trimStart()
  const prefix = start.slice(0, 8192)
  const lastBreak = prefix.lastIndexOf('\n')
  const opening = start.length > prefix.length && lastBreak > 0 ? prefix.slice(0, lastBreak) : prefix
  return renderMarkdownDocument(opening.split('\n', 64).join('\n')).html
}

export function renderMarkdownDocument (raw: string): RenderedMarkdownDoc {
  const env: RenderEnv = { headings: [], seen: new Map() }
  return { html: sanitizeMarkdown(docMd.render(raw, env)), headings: env.headings }
}

function sanitizeMarkdown (unsafeHtml: string): string {
  return typeof window !== 'undefined'
      ? DOMPurify.sanitize(unsafeHtml, {
          ADD_TAGS: ['input', 'math', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mtable', 'mtr', 'mtd', 'mtext', 'mspace', 'annotation', 'mover', 'munder', 'munderover'],
          ADD_ATTR: ['data-local-src', 'target', 'rel', 'checked', 'disabled', 'type', 'xmlns', 'encoding', 'mathvariant', 'stretchy', 'fence', 'separator', 'lspace', 'rspace', 'aria-hidden', 'style']
        })
      : unsafeHtml
}

// Share the document parser and plugins, but keep raw HTML literal in notes,
// including C++ examples such as <vector> and draft text from AI answers.
const noteMd: MarkdownIt = Object.create(docMd, {
  options: { value: { ...docMd.options, html: false } }
})

// Parse as a single document so reference links, nested lists and fenced code
// keep their context. Top-level token ranges map reading positions to Markdown.
export function renderNoteMarkdown (raw: string) {
  const env: RenderEnv = { headings: [], seen: new Map(), note: true }
  const tokens = noteMd.parse(raw, env)
  const offsets = [0]
  for (const newline of raw.matchAll(/\n/g)) offsets.push(newline.index + 1)
  const blocks = []
  let start = 0
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].level !== 0 || tokens[i].nesting === 1) continue
    const first = tokens[start]
    const from = offsets[first.map?.[0] ?? 0]
    const to = first.map ? offsets[first.map[1]] ?? raw.length : raw.length
    const html = sanitizeMarkdown(noteMd.renderer.render(tokens.slice(start, i + 1), noteMd.options, env))
    blocks.push({ from, to, html })
    start = i + 1
  }
  return { blocks, headings: env.headings }
}
