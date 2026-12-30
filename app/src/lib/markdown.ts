import MarkdownIt from 'markdown-it'
import texmath from 'markdown-it-texmath'
import katex from 'katex'
import type { Citation, DocManifestEntry } from '../types'
import { citationIndex, INLINE_MARKER, type CitationTarget } from './citations.ts'
import { highlightCodeHtml, normalizeCodeLanguage } from './highlight.ts'
import { cjkFriendlyEmphasis } from './markdownCjk.ts'
import { stripCiteLines } from './verify.ts'

export const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  highlight: (str: string, lang: string): string => {
    const normalized = normalizeCodeLanguage(lang)
    const classAttr = normalized ? ` class="language-${escapeHtml(normalized)}"` : ''
    return `<pre class="hljs"><code${classAttr}>${highlightCodeHtml(str, normalized)}</code></pre>`
  }
})

md.use(cjkFriendlyEmphasis)
md.use(texmath, {
  engine: katex,
  delimiters: ['brackets', 'dollars'],
  katexOptions: { throwOnError: false, strict: false }
})

const defaultLinkOpen = md.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

// Note references use `[第五讲.pdf · 第 8 页](csref:<refId>)` so the markdown
// stays plain text and every reference still points at a stored anchor.
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const href = tokens[idx].attrGet('href') || ''
  if (href.startsWith('csref:')) {
    const linkId = href.slice(6)
    tokens[idx].attrSet('href', '#')
    tokens[idx].attrSet('data-ref', linkId)
    tokens[idx].attrSet('class', 'ref-link')
    // >>> integration:note-capture-editing
    // The note module resolves link status; markdown stays a pure renderer.
    const status = (env as { csref?: (id: string) => { status: string; title: string } } | undefined)
      ?.csref?.(linkId)
    if (status) {
      tokens[idx].attrSet('data-status', status.status)
      tokens[idx].attrSet('title', status.title)
      tokens[idx].attrJoin('class', `is-${status.status}`)
    }
    // <<< integration:note-capture-editing
  }
  return defaultLinkOpen(tokens, idx, options, env, self)
}

export function escapeHtml (value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

function shortDocName (name: string): string {
  const base = name.replace(/\.[^.]+$/, '').trim()
  return base.length > 10 ? `${base.slice(0, 10)}…` : base
}

function chip (marker: string, target: CitationTarget, registry: DocManifestEntry[]): string {
  if (target.groupedWithRegion) return ''
  const { page, fileId, docKey, citation, ambiguous } = target
  // Bare unresolved markers without a page target stay out of prose and surface in the bottom sources disclosure.
  if (!citation && !page) return ''
  const doc = registry.find(d => d.fileId === fileId)
  const prefix = registry.length > 1 ? (doc ? shortDocName(doc.fileName) : docKey) : ''
  const label = page ? (prefix ? prefix + ' · ' : '') + '第 ' + page + ' 页' : '待核实'
  const text = citation ? String(target.number ?? '?') : `P${page}`
  const attrs = [
    'aria-label="引用 ' + (citation ? text + '，' : '') + escapeHtml(label) + (ambiguous ? '，无法唯一定位' : '') + '"',
    'data-marker="' + escapeHtml(marker) + '"',
    page ? 'data-page="' + page + '"' : '',
    docKey ? 'data-doc="' + escapeHtml(docKey) + '"' : '',
    fileId ? 'data-file-id="' + escapeHtml(fileId) + '"' : '',
    citation && !ambiguous ? 'data-quote="' + escapeHtml(citation.quote) + '"' : ''
  ].filter(Boolean).join(' ')
  return '<button type="button" class="cite ' + (citation ? 'is-verified' : 'is-page-ref') +
    '" ' + attrs + '>' + text + '</button>'
}

// Process only Markdown text tokens. Replacing markers in serialized HTML can
// inject buttons into code, link destinations or other attributes.
const plainText = md.renderer.rules.text!
md.renderer.rules.text = (tokens, idx, options, env, self) => {
  const html = plainText(tokens, idx, options, env, self)
  if (!env?.answerChip) return html
  let last = ''
  let end = 0
  return html.replace(INLINE_MARKER, (marker, _id, _key, _page, offset) => {
    const duplicate = marker === last && !html.slice(end, offset).trim()
    last = marker
    end = offset + marker.length
    return duplicate ? '' : env.answerChip(marker)
  })
}

const defaultTableOpen = md.renderer.rules.table_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

const defaultTableClose = md.renderer.rules.table_close ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))

md.renderer.rules.table_open = (tokens, idx, options, env, self) =>
  `<div class="md-table-wrap">${defaultTableOpen(tokens, idx, options, env, self)}`

md.renderer.rules.table_close = (tokens, idx, options, env, self) =>
  `${defaultTableClose(tokens, idx, options, env, self)}</div>`

export function renderAnswer (
  text: string,
  citations: Citation[] = [],
  docRegistry: DocManifestEntry[] = [],
  index = citationIndex(text, citations, docRegistry)
): string {
  return md.render(stripCiteLines(text), {
    answerChip: (marker: string) => chip(marker, index.resolve(marker), docRegistry)
  })
}

export function renderAnswerInline (
  text: string,
  citations: Citation[] = [],
  docRegistry: DocManifestEntry[] = [],
  index = citationIndex(text, citations, docRegistry)
): string {
  return md.renderInline(stripCiteLines(text), {
    answerChip: (marker: string) => chip(marker, index.resolve(marker), docRegistry)
  })
}

export function renderNote (body: string, env?: Record<string, unknown>): string {
  return md.render(body, env)
}

export function renderNoteInline (body: string, env?: Record<string, unknown>): string {
  return md.renderInline(body, env)
}
