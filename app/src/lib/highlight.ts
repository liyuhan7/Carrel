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

export const CODE_LANGUAGES = [
  { value: '', label: '纯文本' },
  { value: 'python', label: 'Python' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'java', label: 'Java' },
  { value: 'sql', label: 'SQL' },
  { value: 'bash', label: 'Bash' },
  { value: 'json', label: 'JSON' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'go', label: 'Go' },
  { value: 'rust', label: 'Rust' },
  { value: 'yaml', label: 'YAML' },
  { value: 'markdown', label: 'Markdown' }
] as const

const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  ts: 'typescript',
  py: 'python',
  'c++': 'cpp',
  sh: 'bash',
  shell: 'bash',
  xml: 'html',
  rs: 'rust',
  yml: 'yaml',
  md: 'markdown'
}

function escapeCodeHtml (value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

function decodeHtmlEntity (entity: string): string {
  switch (entity) {
    case '&lt;': return '<'
    case '&gt;': return '>'
    case '&amp;': return '&'
    case '&quot;': return '"'
    case '&#x27;':
    case '&#39;':
    case '&apos;': return "'"
    default: {
      const hex = entity.match(/^&#x([0-9a-f]+);$/i)
      if (hex) return String.fromCodePoint(parseInt(hex[1], 16))
      const dec = entity.match(/^&#(\d+);$/)
      if (dec) return String.fromCodePoint(parseInt(dec[1], 10))
      return entity
    }
  }
}

export function normalizeCodeLanguage (lang: string): string {
  return lang.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
}

export function canonicalCodeLanguage (lang: string): string {
  const normalized = normalizeCodeLanguage(lang)
  return LANGUAGE_ALIASES[normalized] ?? normalized
}

export interface HighlightSpan {
  from: number
  to: number
  className: string
}

/** Extracts inline highlight.js class spans with UTF-16 character offsets for ProseMirror decorations. */
export function highlightCodeSpans (code: string, lang = ''): HighlightSpan[] {
  const normalized = normalizeCodeLanguage(lang)
  if (!code || !normalized || !hljs.getLanguage(normalized)) return []
  let html = ''
  try {
    html = hljs.highlight(code, { language: normalized, ignoreIllegals: true }).value
  } catch {
    return []
  }
  const spans: HighlightSpan[] = []
  const stack: Array<{ from: number; className: string }> = []
  const tokenRe = /<span class="([^"]+)">|<\/span>|&(?:#x[0-9a-f]+|#\d+|[a-z]+);|[^<&]+|./gi
  let offset = 0
  for (const match of html.matchAll(tokenRe)) {
    const token = match[0]
    if (match[1] !== undefined) {
      stack.push({ from: offset, className: match[1] })
    } else if (token === '</span>') {
      const open = stack.pop()
      if (open && offset > open.from) {
        spans.push({ from: open.from, to: offset, className: open.className })
      }
    } else if (token.startsWith('&') && token.endsWith(';')) {
      offset += decodeHtmlEntity(token).length
    } else {
      offset += token.length
    }
  }
  return spans
}

/** Highlights code with registered highlight.js grammars and falls back to escaped HTML. */
export function highlightCodeHtml (code: string, lang = ''): string {
  const normalized = normalizeCodeLanguage(lang)
  if (normalized && hljs.getLanguage(normalized)) {
    try {
      return hljs.highlight(code, { language: normalized, ignoreIllegals: true }).value
    } catch {
      // Fall through to plain escaped text.
    }
  }
  return escapeCodeHtml(code)
}
