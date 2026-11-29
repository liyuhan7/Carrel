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
  if (!trimmed) return false
  if (/^(https?:|data:|blob:|mailto:|#|\/)/i.test(trimmed)) return false
  if (/^[a-zA-Z]:[\\/]/.test(trimmed)) return false
  return true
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

interface RenderEnv {
  headings: HeadingItem[]
  seen: Map<string, number>
}

const docMd: MarkdownIt = new MarkdownIt({
  html: false,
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

const defaultHeadingOpen =
  docMd.renderer.rules.heading_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

docMd.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
  const renderEnv = env as RenderEnv | undefined
  const inline = tokens[idx + 1]
  const text = inline?.type === 'inline' ? inline.content.trim() : ''
  const level = Number(tokens[idx].tag.slice(1)) || 1
  if (renderEnv && text) {
    const id = slugifyHeading(text, renderEnv.seen)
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
  if (isRelativeAssetPath(src)) {
    token.attrSet('data-local-src', src)
    token.attrSet('src', TRANSPARENT_PIXEL)
  }
  return defaultImageRule(tokens, idx, options, env, self)
}

const defaultLinkOpen =
  docMd.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

docMd.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const href = tokens[idx].attrGet('href') ?? ''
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

export function renderMarkdownDocument (raw: string): RenderedMarkdownDoc {
  const env: RenderEnv = { headings: [], seen: new Map() }
  const unsafeHtml = docMd.render(raw, env)
  const html =
    typeof window !== 'undefined'
      ? DOMPurify.sanitize(unsafeHtml, {
          ADD_TAGS: ['input', 'math', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mtable', 'mtr', 'mtd', 'mtext', 'mspace', 'annotation', 'mover', 'munder', 'munderover'],
          ADD_ATTR: ['data-local-src', 'target', 'rel', 'checked', 'disabled', 'type', 'xmlns', 'encoding', 'mathvariant', 'stretchy', 'fence', 'separator', 'lspace', 'rspace', 'aria-hidden', 'style']
        })
      : unsafeHtml
  return { html, headings: env.headings }
}
