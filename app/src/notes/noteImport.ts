// Pure Markdown note import pipeline:
// - Lightweight YAML frontmatter parsing (title, course)
// - Title extraction without duplicating top H1 in Carrel's separate title field
// - Code-block-aware migration of relative local images & embedded base64 images to `note-asset:`

const FENCE_OPEN = /^[ \t]{0,3}(`{3,}|~{3,})([^\n]*)$/
const SUPPORTED_IMAGE_EXT = /\.(?:png|jpe?g|webp|gif)$/i

export interface FrontmatterResult {
  fields: Record<string, string>
  body: string
}

export interface ImportImageHandlers {
  importLocalImage: (relPath: string) => Promise<{ assetId: string; url: string } | null>
  saveDataImage: (bytes: Uint8Array, mime: string) => Promise<{ assetId: string; url: string } | null>
}

export interface ImportImageStats {
  importedImages: number
  skippedLocalImages: number
  externalImages: number
}

export interface PreparedImportedNote {
  title: string
  body: string
  courseId: string | null
  stats: ImportImageStats
}

function unquoteYamlValue (raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\n/g, '\n')
      .replace(/\\\\/g, '\\')
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'")
  }
  return trimmed
}

export function parseFrontmatter (raw: string): FrontmatterResult {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!normalized.startsWith('---\n')) {
    return { fields: {}, body: normalized }
  }
  const lines = normalized.split('\n')
  let closeLine = -1
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (trimmed === '---' || trimmed === '...') {
      closeLine = i
      break
    }
    // Bail out if we encounter content that does not look like a YAML header.
    if (trimmed && !trimmed.startsWith('#') && !/^[a-zA-Z0-9_-]+\s*:/.test(lines[i]) && !/^[ \t]+/.test(lines[i])) {
      return { fields: {}, body: normalized }
    }
  }
  if (closeLine === -1) {
    return { fields: {}, body: normalized }
  }

  const fields: Record<string, string> = {}
  for (let i = 1; i < closeLine; i++) {
    const line = lines[i]
    const match = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/)
    if (!match) continue
    const key = match[1].toLowerCase()
    const value = unquoteYamlValue(match[2])
    if (value) fields[key] = value
  }
  const body = lines.slice(closeLine + 1).join('\n').replace(/^\n+/, '')
  return { fields, body }
}

export function extractImportedTitle (
  frontmatterTitle: string | undefined,
  body: string,
  fileName: string
): { title: string; body: string } {
  const fallback = fileName.replace(/\.(?:md|markdown)$/i, '').trim() || '未命名笔记'
  if (frontmatterTitle && frontmatterTitle.trim()) {
    return { title: frontmatterTitle.trim(), body }
  }

  const lines = body.split('\n')
  const firstNonEmpty = lines.findIndex((line) => line.trim().length > 0)
  if (firstNonEmpty >= 0) {
    const h1 = lines[firstNonEmpty].match(/^#[ \t]+(.+?)[ \t]*#*$/)
    if (h1 && h1[1].trim()) {
      const rest = [...lines.slice(0, firstNonEmpty), ...lines.slice(firstNonEmpty + 1)]
        .join('\n')
        .replace(/^\n+/, '')
      return { title: h1[1].trim(), body: rest }
    }
  }

  return { title: fallback, body }
}

function decodeBase64 (b64: string): Uint8Array | null {
  try {
    const cleaned = b64.replace(/\s+/g, '')
    const bin = atob(cleaned)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

function splitByFencedCode (text: string): Array<{ code: boolean; text: string }> {
  const lines = text.split('\n')
  const segments: Array<{ code: boolean; text: string }> = []
  let open: { char: string; len: number; lines: string[] } | null = null
  let proseLines: string[] = []

  const flushProse = () => {
    if (proseLines.length > 0) {
      segments.push({ code: false, text: proseLines.join('\n') })
      proseLines = []
    }
  }

  for (const line of lines) {
    if (!open) {
      const m = line.match(FENCE_OPEN)
      if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
        flushProse()
        open = { char: m[1][0], len: m[1].length, lines: [line] }
        continue
      }
      proseLines.push(line)
      continue
    }

    open.lines.push(line)
    const closePattern = new RegExp(`^[ \\t]{0,3}${open.char}{${open.len},}[ \\t]*$`)
    if (closePattern.test(line)) {
      segments.push({ code: true, text: open.lines.join('\n') })
      open = null
    }
  }

  if (open) {
    segments.push({ code: true, text: open.lines.join('\n') })
  }
  flushProse()
  return segments
}

function splitByInlineCode (text: string): Array<{ code: boolean; text: string }> {
  const parts: Array<{ code: boolean; text: string }> = []
  let cursor = 0
  let i = 0
  while (i < text.length) {
    if (text[i] === '`') {
      let len = 1
      while (i + len < text.length && text[i + len] === '`') len++
      const close = text.indexOf('`'.repeat(len), i + len)
      if (close !== -1) {
        if (i > cursor) parts.push({ code: false, text: text.slice(cursor, i) })
        parts.push({ code: true, text: text.slice(i, close + len) })
        cursor = close + len
        i = cursor
        continue
      }
      i += len
      continue
    }
    i++
  }
  if (cursor < text.length) parts.push({ code: false, text: text.slice(cursor) })
  return parts
}

function isExternalUrl (src: string): boolean {
  return /^(?:https?:)?\/\//i.test(src.trim())
}

function isNoteAsset (src: string): boolean {
  return src.trim().startsWith('note-asset:')
}

function parseDataImageUrl (src: string): { mime: string; bytes: Uint8Array } | null {
  const m = src.trim().match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([a-z0-9+/=\s]+)$/i)
  if (!m) return null
  const bytes = decodeBase64(m[2])
  if (!bytes || bytes.byteLength === 0) return null
  return { mime: m[1].toLowerCase(), bytes }
}

async function replaceAsync (
  input: string,
  regex: RegExp,
  replacer: (match: RegExpExecArray) => Promise<string>
): Promise<string> {
  const out: string[] = []
  let lastIndex = 0
  regex.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = regex.exec(input)) !== null) {
    out.push(input.slice(lastIndex, match.index))
    out.push(await replacer(match))
    lastIndex = match.index + match[0].length
    if (match[0].length === 0) regex.lastIndex++
  }
  out.push(input.slice(lastIndex))
  return out.join('')
}

export async function rewriteMarkdownForImport (
  rawBody: string,
  handlers: ImportImageHandlers
): Promise<{ body: string; stats: ImportImageStats }> {
  const stats: ImportImageStats = { importedImages: 0, skippedLocalImages: 0, externalImages: 0 }
  const cache = new Map<string, string | null>()

  const resolveSource = async (rawSrc: string): Promise<string | null> => {
    const src = rawSrc.trim()
    if (!src || isNoteAsset(src)) return null
    if (isExternalUrl(src)) {
      stats.externalImages++
      return null
    }

    if (cache.has(src)) {
      const hit = cache.get(src)!
      if (hit) stats.importedImages++
      else stats.skippedLocalImages++
      return hit
    }

    let saved: { assetId: string; url: string } | null = null
    const dataImg = parseDataImageUrl(src)
    if (dataImg) {
      saved = await handlers.saveDataImage(dataImg.bytes, dataImg.mime).catch(() => null)
    } else {
      saved = await handlers.importLocalImage(src).catch(() => null)
    }

    const url = saved?.url ?? null
    cache.set(src, url)
    if (url) stats.importedImages++
    else stats.skippedLocalImages++
    return url
  }

  const processInlineProse = async (chunk: string): Promise<string> => {
    // 1. Standard Markdown images: ![alt](<path> "title") or ![alt](path with spaces "title")
    let out = await replaceAsync(
      chunk,
      /!\[([^\]]*)\]\(([^)\n]+?)(?:([ \t]+(?:"[^"\n]*"|'[^'\n]*')))?\)/g,
      async (m) => {
        const alt = m[1]
        const rawTarget = m[2].trim()
        const rawSrc = rawTarget.startsWith('<') && rawTarget.endsWith('>')
          ? rawTarget.slice(1, -1).trim()
          : rawTarget
        const titlePart = m[3] ?? ''
        const migrated = await resolveSource(rawSrc)
        if (!migrated) return m[0]
        return `![${alt}](${migrated}${titlePart})`
      }
    )

    // 2. Obsidian image embeds: ![[path/to/image.png]] or ![[image.png|alt or width]]
    out = await replaceAsync(
      out,
      /!\[\[([^\]|\n]+?)(?:\|([^\]\n]*))?\]\]/g,
      async (m) => {
        const target = m[1].trim()
        if (!SUPPORTED_IMAGE_EXT.test(target)) return m[0]
        const alias = (m[2] ?? '').trim()
        const alt = alias && !/^\d+(?:x\d+)?$/i.test(alias) ? alias : target.split(/[\\/]/).pop() ?? '图片'
        const migrated = await resolveSource(target)
        if (!migrated) return m[0]
        return `![${alt}](${migrated})`
      }
    )

    // 3. Inline HTML <img> tags with local relative or data:image src
    out = await replaceAsync(
      out,
      /<img\b([^>]*?)\bsrc=(?:"([^"]+)"|'([^']+)')([^>]*)>/gi,
      async (m) => {
        const rawSrc = m[2] ?? m[3] ?? ''
        const migrated = await resolveSource(rawSrc)
        if (!migrated) return m[0]
        const attrs = `${m[1]} ${m[4]}`
        const altMatch = attrs.match(/\balt=(?:"([^"]*)"|'([^']*)')/i)
        const alt = (altMatch?.[1] ?? altMatch?.[2] ?? '').trim()
        return `![${alt}](${migrated})`
      }
    )

    return out
  }

  const fenceSegments = splitByFencedCode(rawBody)
  const rebuiltFences: string[] = []
  for (const seg of fenceSegments) {
    if (seg.code) {
      rebuiltFences.push(seg.text)
      continue
    }
    const inlineParts = splitByInlineCode(seg.text)
    const rebuiltInline: string[] = []
    for (const part of inlineParts) {
      rebuiltInline.push(part.code ? part.text : await processInlineProse(part.text))
    }
    rebuiltFences.push(rebuiltInline.join(''))
  }

  return { body: rebuiltFences.join('\n'), stats }
}

export async function prepareImportedNote (
  file: { fileName: string; content: string },
  options: {
    defaultCourseId: string | null
    courses: Array<{ id: string; name: string }>
    handlers: ImportImageHandlers
  }
): Promise<PreparedImportedNote> {
  const { fields, body: afterFm } = parseFrontmatter(file.content)
  const { title, body: afterTitle } = extractImportedTitle(fields.title, afterFm, file.fileName)
  const { body, stats } = await rewriteMarkdownForImport(afterTitle, options.handlers)

  let courseId = options.defaultCourseId
  if (!courseId && fields.course) {
    const wanted = fields.course.trim().toLowerCase()
    const matched = options.courses.find((c) => c.name.trim().toLowerCase() === wanted)
    if (matched) courseId = matched.id
  }

  return { title, body, courseId, stats }
}
