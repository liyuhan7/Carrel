export function formatBytes (bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const pad = (n: number) => String(n).padStart(2, '0')

export function formatTime (ts: number): string {
  const date = new Date(ts)
  const now = new Date()
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const sameDay = date.toDateString() === now.toDateString()
  if (sameDay) return `今天 ${time}`
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return `昨天 ${time}`
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

export function greeting (): string {
  const hour = new Date().getHours()
  if (hour < 6) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export function truncate (text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text
}

const KNOWN_EXT_RE = /\.(pdf|pptx?|docx?|md|markdown|txt|png|jpe?g|webp|gif|svg)$/i
const TRAILING_TERM_RE =
  /(?:[\s\-–—_·|]*[(（【\[]?\s*(?:\d{4}\s*[-–—/]\s*)?\d{4}\s*年?\s*(?:[春夏秋冬]季?(?:学期)?|第[一二三123]学期|学期|(?:spring|summer|fall|autumn|winter)(?:\s*term|\s*semester)?)\s*[)）】\]]?)+$/i
const fileNameCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

export function compareFileNames (a: string, b: string): number {
  return fileNameCollator.compare(a, b)
}

export function displayFileName (name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return ''
  const stripped = trimmed.replace(KNOWN_EXT_RE, '')
  const base = stripped.trim() || trimmed
  return base.replace(/_+/g, ' ').replace(/\s{2,}/g, ' ').trim()
}

export function stripFileTermSuffix (name: string): string {
  const cleaned = name.replace(TRAILING_TERM_RE, '').replace(/[\s\-–—_·|]+$/, '').trim()
  return cleaned || name
}

function cleanLatexFragment (expr: string): string {
  return expr
    .replace(/\\sqrt\{([^}]+)\}/g, '√$1')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1/$2')
    .replace(/\\(?:text|mathrm|mathbf|operatorname)\{([^}]+)\}/g, '$1')
    .replace(/\\(?:times|cdot)/g, '×')
    .replace(/\\(?:leq|le)\b/g, '≤')
    .replace(/\\(?:geq|ge)\b/g, '≥')
    .replace(/\\neq\b/g, '≠')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\(?:rightarrow|to)\b/g, '→')
    .replace(/\\sum\b/g, '∑')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}^_]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function plainExcerpt (markdown: string): string {
  return markdown
    .replace(/```carrel-ui[\s\S]*?```/g, (block) => {
      const m = block.match(/"title"\s*:\s*"([^"]+)"/)
      return m ? ` ${m[1]} ` : ' '
    })
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' ')
    .replace(/\$([^$\n]+)\$/g, (_, expr: string) => cleanLatexFragment(expr))
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\(csref:[^)]*\)/g, (_, label: string) => (
      /^〔?\d+〕?$/.test(label.trim()) ? '' : label
    ))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[c\d+\]\]/gi, '')
    .replace(/〔\d+〕/g, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[#>*_`~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function uid (): string {
  return crypto.randomUUID()
}
