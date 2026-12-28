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

export function displayFileName (name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return ''
  const stripped = trimmed.replace(KNOWN_EXT_RE, '')
  const base = stripped.trim() || trimmed
  return base.replace(/_+/g, ' ').replace(/\s{2,}/g, ' ').trim()
}

export function courseInitials (name: string): string {
  const clean = name.trim()
  if (!clean) return '课'
  const latin = clean.match(/^[A-Za-z][A-Za-z0-9]{0,2}/)
  if (latin) return latin[0].toUpperCase()
  return Array.from(clean)[0] ?? '课'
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
